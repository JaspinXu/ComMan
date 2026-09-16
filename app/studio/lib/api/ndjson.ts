/** Decode complete UTF-8 lines and release the stream on success, error, or abort. */
export async function readNdjson(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  function emit(line: string) { if (line.trim()) onLine(line); }
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) emit(line);
      if (done) { emit(buffer); break; }
    }
  } finally {
    try { await reader.cancel(); } catch { /* Already closed or aborted. */ }
    finally { reader.releaseLock(); }
  }
}
