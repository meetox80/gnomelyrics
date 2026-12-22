const endpoint = 'http://127.0.0.1:47113/';

function send(state) {
  fetch(endpoint, {method: 'POST', body: JSON.stringify(state)}).catch(() => {});
}

chrome.runtime.onMessage.addListener((state, sender) => {
  chrome.storage.session.set({tab: sender.tab.id});
  send(state);
});

chrome.tabs.onRemoved.addListener(async id => {
  const {tab} = await chrome.storage.session.get('tab');
  if (id === tab)
    send(null);
});
