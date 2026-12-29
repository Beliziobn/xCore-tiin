const CHANNEL_NAME = 'sigre_realtime_channel';

let sharedChannel: BroadcastChannel | null = null;
const listeners = new Set<(ev: MessageEvent<any>) => void>();

function ensureSharedChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
      sharedChannel.onmessage = (ev) => {
        listeners.forEach((fn) => {
          try {
            fn(ev);
          } catch {}
        });
      };
    } catch {
      return null;
    }
  }
  return sharedChannel;
}

export function postSigreBroadcast(message: unknown): void {
  const ch = ensureSharedChannel();
  if (!ch) return;
  try {
    ch.postMessage(message);
  } catch {}
}

export function subscribeSigreBroadcast(
  handler: (ev: MessageEvent<any>) => void
): () => void {
  const ch = ensureSharedChannel();
  if (!ch) return () => {};
  listeners.add(handler);
  return () => {
    listeners.delete(handler);
  };
}
