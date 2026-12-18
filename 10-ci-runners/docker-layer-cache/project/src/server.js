import express from "express";

const app = express();
app.get("/", (_req, res) => res.send("Built with a warm layer cache"));
app.listen(3000, () => console.log("Listening on :3000"));
