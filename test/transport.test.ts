import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import { describe, test } from "node:test";

import { exchange } from "../src/transport.ts";

describe("TCP exchange", () => {
  test("sends data and collects the printer reply", async () => {
    const server = createServer((socket) => {
      socket.on("data", () => {
        socket.write(Buffer.from("00,00000\r\n"));
        socket.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;

    try {
      const reply = await exchange(
        { kind: "tcp", host: "127.0.0.1", port },
        new TextEncoder().encode("~S,STATUS\r\n"),
        200,
      );
      assert.equal(new TextDecoder("latin1").decode(reply), "00,00000\r\n");
    } finally {
      server.close();
    }
  });

  test("rejects when the peer resets the connection", async () => {
    const server = createServer((socket) => {
      socket.once("data", () => {
        socket.resetAndDestroy();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;

    try {
      const payload = new Uint8Array(256 * 1024).fill(0x41);
      await assert.rejects(() => exchange({ kind: "tcp", host: "127.0.0.1", port }, payload, 0, 1000));
    } finally {
      server.close();
    }
  });

  test("rejects when the target port refuses connections", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve) => server.close(() => resolve()));

    await assert.rejects(() =>
      exchange({ kind: "tcp", host: "127.0.0.1", port }, new TextEncoder().encode("~V\r\n"), 0, 500),
    );
  });
});
