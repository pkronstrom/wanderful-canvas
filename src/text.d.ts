declare module "*.txt" {
  const content: string;
  export default content;
}
declare module "*.toml" {
  const content: string;
  export default content;
}
declare module "*.mp3" {
  const path: string;
  export default path;
}
