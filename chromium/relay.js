window.addEventListener('message', ({source, data}) => {
  if (source === window && data?.type === 'gnomelyrics' && chrome.runtime?.id)
    chrome.runtime.sendMessage(data.state);
});

window.addEventListener('pagehide', () => {
  if (chrome.runtime?.id)
    chrome.runtime.sendMessage(null);
});
