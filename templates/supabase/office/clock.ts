// The server's clock, as near as this page knows it: walks are timed by it, so everyone sees the same one.
let ahead = 0;
export const now = () => Date.now() + ahead;
export const setClock = (server: number) => void (ahead = server - Date.now());
