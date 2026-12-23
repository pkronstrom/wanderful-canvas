import { useEffect, useState } from "react";
import type { FileRef } from "../shared.ts";
import { bytesOf } from "./api.ts";

/** An address for a stored file that only this page can use. */
export function useFile(file: FileRef | undefined): { address?: string; failed: boolean } {
  const [state, setState] = useState<{ address?: string; failed: boolean }>({ failed: false });
  const { hash, mime } = file ?? {};
  useEffect(() => {
    if (!hash) return;
    let address: string | undefined;
    let gone = false;
    bytesOf(hash).then(
      (bytes) => {
        if (gone) return;
        address = URL.createObjectURL(new Blob([bytes], { type: mime }));
        setState({ address, failed: false });
      },
      () => !gone && setState({ failed: true }),
    );
    return () => {
      gone = true;
      if (address) URL.revokeObjectURL(address);
    };
  }, [hash, mime]);
  return state;
}
