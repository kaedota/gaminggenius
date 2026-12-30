// The poster is the only media fetched before the visitor presses Play.
const player = document.querySelector('#season-one-film');
if (player) {
  const video = player.querySelector('video');
  const button = player.querySelector('button');
  const url = new URL('assets/videos/gg-s01-top8/season.m3u8', document.baseURI).href;
  let stream;
  const fail = () => {
    stream?.destroy();
    stream = null;
    video.removeAttribute('src');
    video.load();
    video.controls = false;
    button.hidden = button.disabled = false;
    player.dataset.state = 'error';
  };

  async function start() {
    button.disabled = true;
    player.dataset.state = 'loading';
    try {
      // Use the built-in HLS player on iOS and Safari.
      if (video.canPlayType('application/vnd.apple.mpegurl') &&
          (/Apple/.test(navigator.vendor) || !window.MediaSource)) {
        video.src = url;
      } else {
        const { default: Hls } = await import('./assets/vendor/hls-1.7.5/hls.light.min.mjs');
        if (Hls.isSupported()) {
          const saveData = navigator.connection?.saveData;
          stream = new Hls({ maxBufferLength: 16, backBufferLength: 10,
            abrEwmaDefaultEstimate: saveData ? 4000000 : 25000000 });
          stream.on(Hls.Events.ERROR, (_, error) => { if (error.fatal) fail(); });
          stream.loadSource(url);
          stream.attachMedia(video);
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = url;
        } else {
          fail();
          return;
        }
      }
      video.controls = true;
      button.hidden = true;
      video.focus({ preventScroll: true });
      await video.play();
      delete player.dataset.state;
    } catch (error) {
      // Keep the native controls available if a browser needs a second gesture.
      if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') fail();
    }
  }

  button.addEventListener('click', start);
  video.addEventListener('error', () => { if (video.hasAttribute('src')) fail(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !document.pictureInPictureElement) video.pause();
  });
  document.addEventListener('beforetoggle', (event) => {
    if (event.newState === 'open' && event.target.matches('dialog')) video.pause();
  }, true);
}
