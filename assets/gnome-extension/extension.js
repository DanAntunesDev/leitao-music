// No Wayland um app não enxerga o que está atrás da própria janela. Esta extensão
// devolve só uma miniatura (1/10 do tamanho) da área pedida: serve pro fundo
// borrado e não dá pra ler nada nela.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

const PATH = '/dev/whoami/LeitaoMusic';
const FACTOR = 10;
const MIN_SIDE = 300;       // áreas pequenas não são atendidas
const MIN_INTERVAL = 300;   // ms entre pedidos
const IFACE = `<node><interface name="dev.whoami.LeitaoMusic">
  <method name="Backdrop">
    <arg type="i" direction="in" name="x"/><arg type="i" direction="in" name="y"/>
    <arg type="i" direction="in" name="width"/><arg type="i" direction="in" name="height"/>
    <arg type="s" direction="out" name="png"/>
  </method>
</interface></node>`;

// fora da classe: se o GNOME carregar a extensão de novo, a carga anterior dá lugar à nova
let exported = null;

function capture(x, y, w, h) {
  return new Promise((resolve, reject) => {
    const out = Gio.MemoryOutputStream.new_resizable();
    new Shell.Screenshot().screenshot_area(x, y, w, h, out, (shot, res) => {
      try {
        shot.screenshot_area_finish(res);
        out.close(null);
        const input = Gio.MemoryInputStream.new_from_bytes(out.steal_as_bytes());
        resolve(GdkPixbuf.Pixbuf.new_from_stream(input, null));
      } catch (e) {
        reject(e);
      }
    });
  });
}

export default class LeitaoMusicExtension extends Extension {
  enable() {
    this._last = 0;
    exported?.unexport();
    exported = Gio.DBusExportedObject.wrapJSObject(IFACE, this);
    exported.export(Gio.DBus.session, PATH);
  }

  disable() {
    exported?.unexport();
    exported = null;
  }

  async BackdropAsync([x, y, width, height], invocation) {
    try {
      const now = GLib.get_monotonic_time() / 1000;
      if (now - this._last < MIN_INTERVAL) throw new Error('muitos pedidos');
      this._last = now;

      const left = Math.max(0, x);
      const top = Math.max(0, y);
      const w = Math.min(global.screen_width, x + width) - left;
      const h = Math.min(global.screen_height, y + height) - top;
      if (w < MIN_SIDE || h < MIN_SIDE) throw new Error('área pequena demais');

      const full = await capture(left, top, w, h);
      const small = full.scale_simple(
        Math.round(w / FACTOR), Math.round(h / FACTOR), GdkPixbuf.InterpType.BILINEAR);
      const [, png] = small.save_to_bufferv('png', [], []);
      invocation.return_value(new GLib.Variant('(s)', [GLib.base64_encode(png)]));
    } catch (e) {
      invocation.return_dbus_error('dev.whoami.LeitaoMusic.Error', e.message);
    }
  }
}
