import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

const PORT = 47113;
const STALE_SECONDS = 90;

export default class GnomeLyricsExtension extends Extension {
    enable() {
        this._label = new St.Label({
            style_class: 'gnomelyrics-line',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._label.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        this._button = new PanelMenu.Button(0.0, this.metadata.name, true);
        this._button.add_child(this._label);
        Main.panel.addToStatusArea(this.uuid, this._button, Main.panel._leftBox.get_n_children(), 'left');
        this._render();

        this._server = new Soup.Server();
        this._server.add_handler('/', (server, message) => this._receive(message));
        this._server.listen_local(PORT, Soup.ServerListenOptions.IPV4_ONLY);
    }

    disable() {
        this._server.disconnect();
        this._server = null;
        this._clearTimer('_lineTimer');
        this._clearTimer('_staleTimer');
        this._button.destroy();
        this._button = null;
        this._label = null;
        this._state = null;
    }

    _receive(message) {
        const origin = message.get_request_headers().get_one('Origin');
        if (message.get_method() !== 'POST' || !origin?.startsWith('chrome-extension://')) {
            message.set_status(Soup.Status.FORBIDDEN, null);
            return;
        }

        const body = message.get_request_body().flatten().get_data();
        this._state = JSON.parse(new TextDecoder().decode(body));
        this._receivedAt = GLib.get_monotonic_time();
        message.set_status(Soup.Status.NO_CONTENT, null);

        this._clearTimer('_staleTimer');
        this._staleTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, STALE_SECONDS, () => {
            this._staleTimer = null;
            this._state = null;
            this._render();
            return GLib.SOURCE_REMOVE;
        });
        this._render();
    }

    _render() {
        this._clearTimer('_lineTimer');

        const state = this._state;
        const visible = Boolean(state?.playing && state.lines.length);
        this._button.visible = visible;
        this._button.container.visible = visible;
        if (!visible)
            return;

        const elapsed = (GLib.get_monotonic_time() - this._receivedAt) / 1000;
        const position = state.position + elapsed * state.speed;
        const next = state.lines.findIndex(([start]) => start > position);
        const current = state.lines[(next < 0 ? state.lines.length : next) - 1];
        this._label.text = current?.[1] || '♪';

        if (next < 0)
            return;

        const delay = Math.ceil((state.lines[next][0] - position) / state.speed);
        this._lineTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._lineTimer = null;
            this._render();
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearTimer(name) {
        if (this[name])
            GLib.source_remove(this[name]);
        this[name] = null;
    }
}
