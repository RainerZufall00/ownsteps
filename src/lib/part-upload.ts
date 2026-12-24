/**
 * Uploading from the browser. Large files go in parts ([E25]): when the
 * connection breaks, the part on its way is sent again as soon as it's back,
 * and a file picked again later goes on where it stopped. Browser-only.
 */

/** The upload failed on the way, not at the server. */
export class ConnectionLost extends Error {}

/** Tries after a broken connection before giving up: about three minutes. */
const RETRY_SECONDS = [1, 2, 4, 8, 15, 30, 60, 60];

type Status = { partBytes: number; parts: number[]; done: boolean };

/** One request with progress – `fetch` can't report that. */
function request<T>(method: string, url: string, body?: FormData | Blob, onSent?: (bytes: number) => void) {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.upload.onprogress = (event) => onSent?.(event.loaded);
    xhr.onload = () => {
      let answer: (T & { error?: string }) | null = null;
      try {
        answer = JSON.parse(xhr.responseText);
      } catch {
        // Nothing to say, or a proxy's error page.
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(answer as T);
      // The proxy is there, the server behind it isn't (yet).
      else if ([502, 503, 504].includes(xhr.status) && !answer?.error) reject(new ConnectionLost());
      else reject(new Error(answer?.error || `HTTP ${xhr.status}`));
    };
    xhr.onerror = () => reject(new ConnectionLost());
    xhr.send(body);
  });
}

/** Repeats what a broken connection stopped. */
async function persistently<T>(run: () => Promise<T>, onWaiting: (waiting: boolean) => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await run();
      onWaiting(false);
      return result;
    } catch (error) {
      if (!(error instanceof ConnectionLost) || attempt === RETRY_SECONDS.length) throw error;
      onWaiting(true);
      await new Promise<void>((resolve) => {
        const go = () => {
          clearTimeout(timer);
          window.removeEventListener("online", go);
          resolve();
        };
        const timer = setTimeout(go, RETRY_SECONDS[attempt] * 1000);
        window.addEventListener("online", go);
      });
    }
  }
}

/**
 * The upload's ID, remembered until it's through, so the same file picked
 * again after closing the page continues it. A file changed in between has
 * another date.
 */
function rememberedId(stepId: number, file: File) {
  const key = `ownsteps_upload:${stepId}:${file.name}:${file.size}:${file.lastModified}`;
  let id: string | null = null;
  try {
    id = localStorage.getItem(key);
  } catch {
    // Storage blocked: works, but can't be continued later.
  }
  if (!id) {
    // Not `crypto.randomUUID()`: that's missing without HTTPS.
    const hex = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
    try {
      localStorage.setItem(key, id);
    } catch {}
  }
  const forget = () => {
    try {
      localStorage.removeItem(key);
    } catch {}
  };
  return { id, forget };
}

/**
 * One file with its form fields to `/api/upload`; resolves to its answer.
 * `onProgress` gets the share sent so far, 0…1.
 */
export async function uploadFile<T>(
  stepId: number,
  file: File,
  fields: Record<string, string | Blob>,
  /** Files larger than this go in parts. */
  partBytes: number,
  onProgress: (fraction: number) => void,
  onWaiting: (waiting: boolean) => void,
): Promise<T> {
  const form = () => {
    const body = new FormData();
    body.append("stepId", String(stepId));
    for (const [name, value] of Object.entries(fields)) body.append(name, value);
    return body;
  };
  if (file.size <= partBytes) {
    const body = form();
    body.append("files", file);
    // Not repeated: without an ID the server might store it twice.
    return request<T>("POST", "/api/upload", body, (bytes) => onProgress(Math.min(bytes / file.size, 1)));
  }

  const { id, forget } = rememberedId(stepId, file);
  const url = `/api/uploads/${id}`;
  try {
    const status = await persistently(() => request<Status>("GET", url), onWaiting);
    const stored = new Set(status.parts);
    let sent = 0;
    for (let part = 0; !status.done && part * status.partBytes < file.size; part++) {
      const blob = file.slice(part * status.partBytes, (part + 1) * status.partBytes);
      if (!stored.has(part)) {
        await persistently(
          () => request("PUT", `${url}/${part}`, blob, (bytes) => onProgress((sent + Math.min(bytes, blob.size)) / file.size)),
          onWaiting,
        );
      }
      sent += blob.size;
      onProgress(sent / file.size);
    }
    const answer = await persistently(() => {
      const body = form();
      for (const [name, value] of Object.entries({ uploadId: id, fileName: file.name, mimeType: file.type, size: file.size })) {
        body.append(name, String(value));
      }
      return request<T>("POST", "/api/upload", body);
    }, onWaiting);
    forget();
    return answer;
  } catch (error) {
    // Anything the server refused starts over next time.
    if (!(error instanceof ConnectionLost)) forget();
    throw error;
  }
}
