const CHANNEL_NAME = 'cinema.auth.session';

export function createAuthChannel(onMessage, Channel = globalThis.BroadcastChannel) {
  if (typeof onMessage !== 'function') {
    throw new TypeError('Hàm xử lý tin nhắn không hợp lệ.');
  }

  if (typeof Channel !== 'function') {
    return {
      supported: false,
      publish() {},
      close() {},
    };
  }

  const channel = new Channel(CHANNEL_NAME);
  let closed = false;

  function handleMessage(event) {
    onMessage(event.data);
  }

  channel.addEventListener('message', handleMessage);

  return {
    supported: true,

    publish(message) {
      if (!closed) {
        channel.postMessage(message);
      }
    },

    close() {
      if (closed) {
        return;
      }

      closed = true;
      channel.removeEventListener('message', handleMessage);
      channel.close();
    },
  };
}
