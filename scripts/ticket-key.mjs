import { generateKeyPairSync } from "node:crypto";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
console.log(`TICKET_SIGNING_KEY='${JSON.stringify(privateKey.export({ format: "jwk" }))}'`);
console.log(`TICKET_VERIFY_KEY='${JSON.stringify(publicKey.export({ format: "jwk" }))}'`);
