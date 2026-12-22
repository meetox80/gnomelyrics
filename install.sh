#!/bin/sh
set -e

uuid=gnomelyrics@meetox80
root=$(cd "$(dirname "$0")" && pwd)
target="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"

mkdir -p "$target"
ln -sfn "$root/shell" "$target/$uuid"

enabled=$(gsettings get org.gnome.shell enabled-extensions)
case $enabled in
    *"'$uuid'"*) ;;
    "@as []") gsettings set org.gnome.shell enabled-extensions "['$uuid']" ;;
    *) gsettings set org.gnome.shell enabled-extensions "${enabled%]}, '$uuid']" ;;
esac
