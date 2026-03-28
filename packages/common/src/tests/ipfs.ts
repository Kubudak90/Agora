import assert from "node:assert/strict";
import {
  isValidLocalStoreCid,
  isValidPinnedSpecCid,
  isValidStoredIpfsUri,
} from "../index.js";

const pinnedCid =
  "ipfs://bafybeigdyrzt5x6b2l3yhc6z7fr5s3g2i6lhgscx4t6q6mk6s3kqj4l7e";
const localStoreCid = `ipfs://local-${"a".repeat(64)}`;

assert.equal(isValidPinnedSpecCid(pinnedCid), true);
assert.equal(isValidStoredIpfsUri(pinnedCid), true);

assert.equal(isValidLocalStoreCid(localStoreCid), true);
assert.equal(isValidPinnedSpecCid(localStoreCid), false);
assert.equal(isValidStoredIpfsUri(localStoreCid), true);

assert.equal(isValidStoredIpfsUri("ipfs://qmtestdeploy"), false);
assert.equal(isValidStoredIpfsUri("https://example.com/spec.json"), false);

console.log("ipfs helpers validation passed");
