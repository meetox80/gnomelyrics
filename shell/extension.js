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
const FADE_OUT = 120;
const FADE_IN = 240;
const SHIFT = 8;
const COVER_URL = 'https://i.scdn.co/image/';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async');

export default class GnomeLyricsExtension extends Extension {
    enable() {
        this._cover = new St.Bin({
            style_class: 'gnomelyrics-cover',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._track = this._createLabel('gnomelyrics-track');
        this._words = this._createLabel('gnomelyrics-line');
        this._note = new St.Icon({
            icon_name: 'audio-x-generic-symbolic',
            style_class: 'gnomelyrics-note',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._line = new St.BoxLayout({y_align: Clutter.ActorAlign.CENTER});
        this._line.add_child(this._words);
        this._line.add_child(this._note);

        this._pill = new St.BoxLayout({
            style_class: 'gnomelyrics-pill',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._pill.add_child(this._cover);
        this._pill.add_child(this._track);
        this._pill.add_child(this._line);

        this._button = new PanelMenu.Button(0.0, this.metadata.name, true);
        this._button.set({reactive: false, can_focus: false, track_hover: false});
        this._button.add_child(this._pill);
        Main.panel.addToStatusArea(this.uuid, this._button, Main.panel._leftBox.get_n_children(), 'left');
        this._session = new Soup.Session();
        this._shown = false;
        this._pill.opacity = 0;
        this._button.visible = false;
        this._button.container.visible = false;
        this._line.visible = false;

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
        this._pill = null;
        this._cover = null;
        this._track = null;
        this._line = null;
        this._words = null;
        this._note = null;
        this._coverId = null;
        this._trackText = null;
        this._lineText = null;
        this._lyrics = null;
        this._state = null;
    }

    _createLabel(styleClass) {
        const label = new St.Label({style_class: styleClass, y_align: Clutter.ActorAlign.CENTER});
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        return label;
    }

    _swap(actor, apply) {
        actor.ease({
            opacity: 0,
            translation_y: -SHIFT,
            duration: FADE_OUT,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => {
                const width = actor.width;
                apply();
                actor.set_width(-1);
                const [, target] = actor.get_preferred_width(-1);
                actor.set_width(width);
                actor.translation_y = SHIFT;
                actor.ease({
                    opacity: 255,
                    translation_y: 0,
                    width: target,
                    duration: FADE_IN,
                    mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
                    onComplete: () => actor.set_width(-1),
                });
            },
        });
    }

    _reserveLineWidth(texts) {
        const widest = Math.max(...texts.map(text => {
            this._words.text = text;
            return this._words.get_preferred_width(-1)[1];
        }));
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        this._line.style = `min-width: ${Math.ceil(widest / scaleFactor)}px;`;
    }

    _setShown(shown) {
        if (shown === this._shown)
            return;

        this._shown = shown;
        if (shown) {
            this._button.visible = true;
            this._button.container.visible = true;
            this._pill.translation_x = -SHIFT * 3;
        }

        this._pill.ease({
            opacity: shown ? 255 : 0,
            translation_x: shown ? 0 : -SHIFT * 3,
            duration: FADE_IN,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            onComplete: () => {
                this._button.visible = shown;
                this._button.container.visible = shown;
            },
        });
    }

    async _showCover(id) {
        if (id === this._coverId)
            return;

        this._coverId = id;
        this._cover.remove_all_transitions();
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

        if (session !== this._session || id !== this._coverId)
            return;

        this._cover.style = `background-image: url("${GLib.filename_to_uri(path, null)}");`;
        this._cover.set_pivot_point(0.5, 0.5);
        this._cover.set({opacity: 0, scale_x: 0.5, scale_y: 0.5});
        this._cover.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            duration: FADE_IN,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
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
        this._setShown(Boolean(state?.playing));
        if (!state?.playing)
            return;

        const track = [state.title, state.artist].filter(Boolean).join(' · ');
        if (track !== this._trackText) {
            this._trackText = track;
            this._swap(this._track, () => (this._track.text = this._trackText));
        }
        this._showCover(state.cover);

        if (!state.lines.length) {
            this._line.remove_all_transitions();
            this._line.visible = false;
            this._lineText = null;
            return;
        }

        const elapsed = (GLib.get_monotonic_time() - this._receivedAt) / 1000;
        const position = state.position + elapsed * state.speed + FADE_OUT;
        const next = state.lines.findIndex(([start]) => start > position);
        const current = state.lines[(next < 0 ? state.lines.length : next) - 1];
        const clean = text => text.replace('♪', '').trim();
        const line = clean(current?.[1] ?? '');
        const texts = state.lines.map(([, text]) => clean(text));
        const lyrics = texts.join('\n');

        if (!this._line.visible) {
            this._line.set({visible: true, opacity: 0, width: 0});
            this._lineText = null;
            this._lyrics = null;
        }
        if (line !== this._lineText || lyrics !== this._lyrics) {
            this._lineText = line;
            this._lyrics = lyrics;
            this._swap(this._line, () => {
                this._reserveLineWidth(texts);
                this._words.text = this._lineText;
                this._words.visible = Boolean(this._lineText);
                this._note.visible = !this._lineText;
            });
        }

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
