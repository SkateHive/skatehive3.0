import assert from "node:assert/strict";
import test from "node:test";
import { decryptPostImage, readPrivatePostImages, uploadPrivatePostImage } from "../privatePostImages";

test("an attachment uploads as anonymous ciphertext and decrypts only with its sealed manifest", async t => {
  const cid = "bafy" + "a".repeat(55);
  let uploaded: File | undefined;
  class MockXhr extends EventTarget {
    status = 200;
    responseText = JSON.stringify({ IpfsHash: cid });
    open() {}
    async send(form: FormData) {
      uploaded = form.get("file") as File;
      this.dispatchEvent(new Event("load"));
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, "XMLHttpRequest");
  Object.defineProperty(globalThis, "XMLHttpRequest", { configurable: true, value: MockXhr });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "XMLHttpRequest", original);
    else Reflect.deleteProperty(globalThis, "XMLHttpRequest");
  });
  const file = new File(["secret photo bytes"], "secret-spot.png", { type: "image/png" });
  const entry = await uploadPrivatePostImage(file);
  assert.ok(uploaded);
  assert.equal(uploaded.name, "attachment.bin");
  assert.equal(uploaded.type, "application/octet-stream");
  assert.equal(uploaded.size, file.size + 16);
  assert.ok(!(await uploaded.text()).includes("secret"));
  t.mock.method(globalThis, "fetch", () => Promise.resolve(new Response(uploaded)));
  assert.deepEqual(readPrivatePostImages({ private_images: [entry] }), [entry]);
  const opened = await decryptPostImage(entry);
  assert.equal(opened.type, file.type);
  assert.equal(await opened.text(), await file.text());
  const other = await uploadPrivatePostImage(file);
  assert.notEqual(entry.key, other.key);
  assert.notEqual(entry.iv, other.iv);
  await assert.rejects(decryptPostImage(entry));
  assert.deepEqual(readPrivatePostImages({ private_images: [{ ...entry, cid: "https://other.example/" }] }), []);
});
