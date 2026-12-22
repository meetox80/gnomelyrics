# gnomelyrics

The song playing in the Spotify web player, with its cover and synced lyrics, on the left side of the GNOME top bar

Made for my own setup/ the Spotify web app running in ungoogled-chromium widevine

![The pill in the GNOME top bar showing cover, song and lyric line](docs/preview.png)

## Install

1. `./install.sh`, then log out and back in.
2. Open `chrome://extensions`, enable Developer mode, choose Load unpacked and pick the `chromium` folder
3. Restart the Spotify web app and play something

The pill is shown while a song is playing. Lyrics appear when the song has synced ones

## How it works

`chromium` reads the player state and lyrics from open.spotify.com and posts them to `127.0.0.1:47113`, where the Shell extension in `shell` listens and follows the timing
