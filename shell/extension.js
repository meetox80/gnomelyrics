import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

const PORT = 47113;
const STALE_SECONDS = 90;
const COVER_URL = 'https://i.scdn.co/image/';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');

export default class GnomeLyricsExtension extends Extension {
    enable() {
        this._cover = new St.Bin({
            style_class: 'gnomelyrics-cover',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._track = this._createLabel('gnomelyrics-track');
        this._line = this._createLabel('gnomelyrics-line');

        const pill = new St.BoxLayout({
            style_class: 'gnomelyrics-pill',
            y_align: Clutter.ActorAlign.CENTER,
        });
        pill.add_child(this._cover);
        pill.add_child(this._track);
        pill.add_child(this._line);

        this._button = new PanelMenu.Button(0.0, this.metadata.name, true);
        this._button.set({reactive: false, can_focus: false, track_hover: false});
        this._button.add_child(pill);
        Main.panel.addToStatusArea(this.uuid, this._button, Main.panel._leftBox.get_n_children(), 'left');
        this._session = new Soup.Session();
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
        this._session.abort();
        this._session = null;
        this._button.destroy();
        this._button = null;
        this._cover = null;
        this._track = null;
        this._line = null;
        this._coverId = null;
        this._state = null;
    }

    _createLabel(styleClass) {
        const label = new St.Label({style_class: styleClass, y_align: Clutter.ActorAlign.CENTER});
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        return label;
    }

    async _showCover(id) {
        if (id === this._coverId)
            return;

        this._coverId = id;
        this._cover.style = null;
        if (!/^[0-9a-f]+$/.test(id))
            return;

        const directory = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'gnomelyrics']);
        const path = GLib.build_filenamev([directory, id]);
        const session = this._session;

        try {
            if (!GLib.file_test(path, GLib.FileTest.EXISTS)) {
                const message = Soup.Message.new('GET', `${COVER_URL}${id}`);
                const bytes = await session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null);
                if (message.get_status() !== Soup.Status.OK)
                    throw new Error(`Cover request failed with ${message.get_status()}`);
                GLib.mkdir_with_parents(directory, 0o700);
                GLib.file_set_contents(path, bytes.get_data());
            }
        } catch (error) {
            if (session === this._session) {
                this._coverId = null;
                console.warn(error.message);
            }
            return;
        }

        if (session === this._session && id === this._coverId)
            this._cover.style = `background-image: url("${GLib.filename_to_uri(path, null)}");`;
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
        const visible = Boolean(state?.playing);
        this._button.visible = visible;
        this._button.container.visible = visible;
        if (!visible)
            return;

        this._track.text = [state.title, state.artist].filter(Boolean).join(' · ');
        this._showCover(state.cover);
        this._line.visible = state.lines.length > 0;
        if (!this._line.visible)
            return;

        const elapsed = (GLib.get_monotonic_time() - this._receivedAt) / 1000;
        const position = state.position + elapsed * state.speed;
        const next = state.lines.findIndex(([start]) => start > position);
        const current = state.lines[(next < 0 ? state.lines.length : next) - 1];
        this._line.text = current?.[1] || '♪';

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
