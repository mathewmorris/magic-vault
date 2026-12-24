import http from "node:http";
import { writeFileSync } from "node:fs";
const n = { total: 0, documents: 0, api: 0, image: 0, static: 0, rsc: 0 };
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (name, req, ...rest) {
  if (name === "request") {
    n.total++;
    const u = req.url ?? "";
    if (u.startsWith("/_next/static")) n.static++;
    else if (u.startsWith("/_next/image")) n.image++;
    else if (u.startsWith("/api/")) n.api++;
    else if (req.headers["sec-fetch-dest"] === "document") n.documents++;
    else if (u.includes("_rsc=")) n.rsc++;
    writeFileSync("e2e-out/count.json", JSON.stringify(n));
  }
  return emit.call(this, name, req, ...rest);
};
