import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parseMultipart, TMP_DIR } from "@/lib/multipart";

function request(form: FormData) {
  return new Request("http://localhost/upload", { method: "POST", body: form });
}

function filesInTmp() {
  return fs.existsSync(TMP_DIR) ? fs.readdirSync(TMP_DIR) : [];
}

/** Breaks off in the middle of a file. */
function brokenRequest() {
  return new Request("http://localhost/upload", {
    method: "POST",
    headers: { "Content-Type": "multipart/form-data; boundary=xyz" },
    body: '--xyz\r\nContent-Disposition: form-data; name="file"; filename="a.jpg"\r\n\r\nunfinished',
  });
}

describe("parseMultipart", () => {
  it("streams files to disk and keeps text fields", async () => {
    const form = new FormData();
    form.set("stepId", "7");
    form.set("file", new File(["hello video"], "Müller Ü.mp4", { type: "video/mp4" }));

    const parsed = await parseMultipart(request(form), () => 1000);
    const file = parsed.file("file")!;

    expect(parsed.fields.get("stepId")).toBe("7");
    expect(file).toMatchObject({ name: "Müller Ü.mp4", type: "video/mp4", size: 11 });
    expect(fs.readFileSync(file.path, "utf8")).toBe("hello video");

    await parsed.dispose();
    expect(fs.existsSync(file.path)).toBe(false);
  });

  it("stops writing a file at its limit but reports its real size", async () => {
    const form = new FormData();
    form.set("small", new File(["x".repeat(10)], "a.jpg", { type: "image/jpeg" }));
    form.set("big", new File(["y".repeat(5000)], "b.mp4", { type: "video/mp4" }));

    const parsed = await parseMultipart(request(form), (type) =>
      type.startsWith("video/") ? 100 : 1000,
    );

    const big = parsed.file("big")!;
    expect(big.size).toBe(5000);
    expect(fs.statSync(big.path).size).toBeLessThanOrEqual(100);
    expect(parsed.file("small")!.size).toBe(10);
    await parsed.dispose();
  });

  it("refuses more files than it takes instead of dropping some silently", async () => {
    const before = filesInTmp().length;
    const form = (count: number) => {
      const data = new FormData();
      for (let i = 0; i < count; i++) data.append("files", new File(["x"], `${i}.jpg`, { type: "image/jpeg" }));
      return request(data);
    };
    await expect(parseMultipart(form(21), () => 1000)).rejects.toMatchObject({ code: "invalid_request" });
    expect(filesInTmp()).toHaveLength(before);

    const parsed = await parseMultipart(form(20), () => 1000);
    expect(parsed.files).toHaveLength(20);
    await parsed.dispose();
  });

  it("refuses bodies that aren't multipart and leaves nothing behind", async () => {
    const before = filesInTmp().length;
    await expect(
      parseMultipart(
        new Request("http://localhost/upload", { method: "POST", body: "{}" }),
        () => 1000,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });

    await expect(parseMultipart(brokenRequest(), () => 1000)).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect(filesInTmp().length).toBe(before);
  });

  it("leaves nothing behind when the disk is slower than the upload breaks off", async () => {
    const before = filesInTmp().length;
    const open = fs.open;
    const opened: Promise<void>[] = [];
    const slow = vi.spyOn(fs, "open").mockImplementation(((...args: unknown[]) => {
      const done = args.pop() as (...result: unknown[]) => void;
      opened.push(
        new Promise((resolve) => {
          setTimeout(() => {
            (open as (...a: unknown[]) => void)(...args, (...result: unknown[]) => {
              done(...result);
              resolve();
            });
          }, 50);
        }),
      );
    }) as never);
    try {
      await expect(parseMultipart(brokenRequest(), () => 1000)).rejects.toMatchObject({
        code: "invalid_request",
      });
      await Promise.all(opened);
    } finally {
      slow.mockRestore();
    }
    expect(opened).toHaveLength(1);
    expect(filesInTmp().length).toBe(before);
  });
});
