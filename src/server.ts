import { Store } from "./store.js";
import { api } from "./http.js";
const store = new Store("data/cases.json");
await store.seed();
const port = Number(process.env.PORT ?? 3000);
api(store).listen(port, "127.0.0.1", () =>
  console.log("Voicedesk: http://127.0.0.1:" + port),
);
