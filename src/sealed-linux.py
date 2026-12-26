"""Starts a program that reaches nothing: python3 sealed-linux.py [--write <folder>] <file or folder to read>... -- <program> <words>...

What `sandbox-exec` does on a Mac. Landlock closes all files but those that are named, and a filter for calls to the system
closes the web, other programs and other processes. Both stay for good, also over exec. When any of it does not work, nothing starts.
Whether a file exists, and how large it is, can still be seen: Landlock does not cover that.
"""
import ctypes, os, platform, struct, sys

libc = ctypes.CDLL(None, use_errno=True)


def call(name, result):
    if result < 0:
        sys.exit(f"{name}: {os.strerror(ctypes.get_errno())}")
    return result


def close_files(readable, program, writable):
    EXECUTE, WRITE, READ, READ_DIR, REMOVE, MAKE, TRUNCATE = 1, 2, 4, 8, 1 << 5, 1 << 8, 1 << 14
    if call("Landlock", libc.syscall(444, None, 0, 1)) < 4:
        sys.exit("This Linux is too old.")
    # Every right to files that there is in version 4, and both to TCP.
    rules = call("ruleset", libc.syscall(444, struct.pack("QQ", (1 << 15) - 1, 3), 16, 0))
    # The system starts a program by way of its loader.
    loader = os.path.realpath("/lib64/ld-linux-x86-64.so.2")
    named = [(path, READ | READ_DIR if os.path.isdir(path) else READ) for path in readable]
    always = [(program, READ | EXECUTE), (loader, READ | EXECUTE), ("/dev/null", READ | WRITE)]
    # Bun looks up where its own stack is. This is the file of this process alone.
    always.append(("/proc/self/maps", READ))
    # Ordinary files, and nothing that could be run.
    if writable:
        always.append((writable, READ | READ_DIR | WRITE | REMOVE | MAKE | TRUNCATE))
    for path, rights in [*named, *always]:
        at = os.open(path, os.O_PATH | os.O_CLOEXEC)
        call(path, libc.syscall(445, rules, 1, struct.pack("=Qi", rights, at), 0))
        os.close(at)
    call("no new rights", libc.prctl(38, 1, 0, 0, 0))
    call("restrict", libc.syscall(446, rules, 0))
    os.close(rules)


def close_calls():
    LOAD, EQUAL, AT_LEAST, SET, RETURN = 0x20, 0x15, 0x35, 0x45, 0x06
    ALLOW, KILL, NO, UNKNOWN = 0x7FFF0000, 0x80000000, 0x00050000 | 1, 0x00050000 | 38
    line = lambda code, k, yes=0, no=0: struct.pack("HBBI", code, yes, no, k)
    never = [
        41, 42, 49, 50, 43, 288,  # the web, and sockets of any kind
        57, 58, 322,  # another process. `clone` is looked at below
        62, 200, 129, 297, 424, 434, 438,  # signals to others, and taking what they have open
        101, 310, 311, 312,  # looking into others
        425, 426, 427,  # io_uring, which does all of this past the filter
        29, 30, 31, 67, 64, 65, 66, 68, 69, 70, 71, 240, 241,  # memory and messages that are shared by name
        # What Landlock leaves open: rights, owners, times and labels of files, and watching folders.
        90, 91, 92, 93, 94, 132, 235, 260, 261, 268, 280, 452, *range(188, 200), 253, 254, 294, 300, 301,
        141, 142, 144, 203, 251, 314,  # how much others may run
        # Keys, the kernel's own programs and measuring, mounts, and other namespaces.
        248, 249, 250, 298, 321, 323, 165, 166, 272, 308, 155, 161,
    ]
    lines = [
        line(LOAD, 4), line(EQUAL, 0xC000003E, 1), line(RETURN, KILL),  # x86-64
        line(LOAD, 0), line(AT_LEAST, 0x40000000, 0, 1), line(RETURN, KILL),  # and not its other set of numbers
    ]
    for number in never:
        lines += [line(EQUAL, number, 0, 1), line(RETURN, NO)]
    # The words for this one are in memory, where a filter cannot look. Without it the C library takes `clone`.
    lines += [line(EQUAL, 435, 0, 1), line(RETURN, UNKNOWN)]
    # Only threads.
    lines += [line(EQUAL, 56, 0, 4), line(LOAD, 16), line(SET, 0x10000, 1), line(RETURN, NO), line(RETURN, ALLOW)]
    # A signal only to itself. Its number stays the same over exec.
    lines += [line(EQUAL, 234, 0, 4), line(LOAD, 16), line(EQUAL, os.getpid(), 1), line(RETURN, NO), line(RETURN, ALLOW)]
    # Limits only of itself.
    lines += [line(EQUAL, 302, 0, 4), line(LOAD, 16), line(EQUAL, 0, 1), line(RETURN, NO), line(RETURN, ALLOW)]
    # A pipe could send signals to others: F_SETOWN, F_SETSIG, F_SETOWN_EX.
    lines += [line(EQUAL, 72, 0, 6), line(LOAD, 24), line(EQUAL, 8, 2), line(EQUAL, 10, 1), line(EQUAL, 15, 0, 1), line(RETURN, NO), line(RETURN, ALLOW)]
    lines += [line(RETURN, ALLOW)]
    code = ctypes.create_string_buffer(b"".join(lines))
    call("filter", libc.prctl(22, 2, struct.pack("HxxxxxxQ", len(lines), ctypes.addressof(code)), 0, 0))


if platform.system() != "Linux" or platform.machine() != "x86_64":
    sys.exit("Only for Linux on x86-64.")
split = sys.argv.index("--")
readable, words = sys.argv[1:split], sys.argv[split + 1:]
writable = None
if readable[:1] == ["--write"]:
    writable, readable = readable[1], readable[2:]
os.closerange(3, 4096)
close_files(readable, words[0], writable)
close_calls()
os.execve(words[0], words, {})
