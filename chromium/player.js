(() => {
  const credentials = {};
  const lyrics = new Map();
  const nativeFetch = window.fetch;
  let player = null;

  window.fetch = function (input, init) {
    const url = String(input?.url ?? input);
    if (/^https:\/\/[^/]*spclient[^/]*\.spotify\.com\//.test(url)) {
      const headers = new Headers(init?.headers ?? input?.headers);
      for (const name of ['authorization', 'client-token']) {
        if (headers.has(name))
          credentials[name] = headers.get(name);
      }
    }
    return nativeFetch.apply(this, arguments);
  };

  function findPlayer() {
    const fibers = [];
    for (const element of document.querySelectorAll('body, body > *, body > * > *')) {
      const key = Object.keys(element).find(name => name.startsWith('__reactContainer$'));
      if (key)
        fibers.push(element[key].stateNode.current);
    }

    for (let i = 0; i < fibers.length; i++) {
      const {child, sibling, memoizedProps} = fibers[i];
      const api = memoizedProps?.value?.resolveNoThrow && memoizedProps.value.resolve(Symbol.for('PlayerAPI'));
      if (api)
        return api;
      if (child)
        fibers.push(child);
      if (sibling)
        fibers.push(sibling);
    }
    return null;
  }

  async function download(id) {
    const response = await nativeFetch(
      `https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}?format=json&vocalRemoval=false&market=from_token`,
      {headers: {...credentials, 'app-platform': 'WebPlayer', accept: 'application/json'}});

    if (response.status === 403 || response.status === 404)
      return [];
    if (!response.ok)
      throw new Error(`Lyrics request failed with ${response.status}`);

    const {lyrics: {syncType, lines}} = await response.json();
    if (syncType === 'UNSYNCED')
      return [];
    return lines.map(line => [Number(line.startTimeMs), line.words]);
  }

  function load(uri) {
    if (lyrics.has(uri) || !credentials.authorization)
      return;

    lyrics.set(uri, null);
    download(uri.split(':')[2]).then(
      lines => {
        lyrics.set(uri, lines);
        publish();
      },
      () => setTimeout(() => lyrics.delete(uri), 5000));
  }

  function snapshot() {
    const state = player.getState();
    const uri = state?.item?.uri;
    if (!uri?.startsWith('spotify:track:'))
      return null;

    load(uri);
    const playing = !state.isPaused && !state.isBuffering;
    const speed = state.speed || 1;
    const elapsed = playing ? (Date.now() - state.timestamp) * speed : 0;
    const {name, artists, images} = state.item;
    const image = images?.find(({label}) => label === 'small') ?? images?.[0];

    return {
      title: name,
      artist: artists?.map(artist => artist.name).join(', ') ?? '',
      cover: image?.url.split(/[:/]/).pop() ?? '',
      playing,
      speed,
      position: state.positionAsOfTimestamp + elapsed,
      lines: lyrics.get(uri) ?? [],
    };
  }

  function publish() {
    window.postMessage({type: 'gnomelyrics', state: snapshot()}, location.origin);
  }

  const search = setInterval(() => {
    player = findPlayer();
    if (!player)
      return;

    clearInterval(search);
    player.getEvents().addListener('update', publish);
    setInterval(publish, 2000);
    publish();
  }, 500);
})();
