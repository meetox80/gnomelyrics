# gnomelyrics

Synced lyrics from the Spotify web player on the left side of the GNOME top bar.

## Install

1. `./install.sh`, then log out and back in.
2. Open `chrome://extensions`, enable Developer mode, choose Load unpacked and pick the `chromium` folder.
3. Restart the Spotify web app and play something.

The line is shown while a track with synced lyrics is playing.

## How it works

`chromium` reads the player state and lyrics from open.spotify.com and posts them to `127.0.0.1:47113`, where the Shell extension in `shell` listens and follows the timing.
