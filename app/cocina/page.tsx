"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { db } from "../lib/firebase";
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  type Timestamp,
} from "firebase/firestore";

interface PedidoItem {
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  regalo?: string;
}

interface Pedido {
  id: string;
  numeroPedido?: string;
  items: PedidoItem[];
  total: number;
  estado: string;
  tipo: string;
  pago: string;
  cliente: { nombre: string; telefono: string };
  direccion?: string;
  notas?: string;
  timestamp: Timestamp | null;
  esReserva?: boolean;
  fechaReserva?: string;
  horaReserva?: string;
  abonaCon?: number;
  ts_recepcionado?: Timestamp;
  ts_en_proceso?: Timestamp;
  ts_listo?: Timestamp;
}

function fmt(price: number): string {
  return price.toLocaleString("es-AR");
}

function timeAgo(ts: Timestamp | null): string {
  if (!ts) return "";
  const diff = Math.floor((Date.now() - ts.toMillis()) / 1000);
  if (diff < 60) return `hace ${diff}s`;
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  return `hace ${Math.floor(diff / 3600)}h`;
}

export default function CocinaPage() {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [reservas, setReservas] = useState<Pedido[]>([]);
  const [historial, setHistorial] = useState<Pedido[]>([]);
  const [showHistorial, setShowHistorial] = useState(false);
  const [vistaHistorial, setVistaHistorial] = useState<"hoy" | "todo">("hoy");
  const [loading, setLoading] = useState(true);
  const [marking, setMarking] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>("default");
  const [vistaReservas, setVistaReservas] = useState<"hoy" | "todo">("hoy");
  const soundEnabledRef = useRef(false);
  const prevCountRef = useRef<number | null>(null);
  const audioRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && localStorage.getItem("cocina_sound") === "1") {
      setSoundEnabled(true);
    }
    if ("Notification" in window) {
      setNotifPermission(Notification.permission);
    }
  }, []);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    if (typeof window !== "undefined") {
      localStorage.setItem("cocina_sound", soundEnabled ? "1" : "0");
    }
  }, [soundEnabled]);

  const requestNotifPermission = async () => {
    if ("Notification" in window && Notification.permission === "default") {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
    }
  };

  const sendNotification = (titulo: string, cuerpo: string) => {
    if ("Notification" in window && Notification.permission === "granted") {
      try { new Notification(titulo, { body: cuerpo, icon: "/logonoteenrolles.jpeg" }); } catch {}
    }
  };

  const playAlert = useCallback(async () => {
    try {
      if (!audioRef.current) audioRef.current = new AudioContext();
      const ctx = audioRef.current;
      if (ctx.state === "suspended") await ctx.resume();

      for (let rep = 0; rep < 3; rep++) {
        const offset = rep * 1.2;
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();

        osc1.type = "sine";
        osc2.type = "sine";
        gain.gain.setValueAtTime(0.4, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + offset + 1);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);

        osc1.frequency.setValueAtTime(880, ctx.currentTime + offset);
        osc1.frequency.setValueAtTime(1100, ctx.currentTime + offset + 0.2);
        osc1.frequency.setValueAtTime(1320, ctx.currentTime + offset + 0.4);

        osc2.frequency.setValueAtTime(1100, ctx.currentTime + offset + 0.2);
        osc2.frequency.setValueAtTime(1320, ctx.currentTime + offset + 0.4);

        osc1.start(ctx.currentTime + offset);
        osc2.start(ctx.currentTime + offset + 0.2);
        osc1.stop(ctx.currentTime + offset + 1);
        osc2.stop(ctx.currentTime + offset + 1);
      }
    } catch (e) {
      console.error("Error reproduciendo sonido:", e);
    }
  }, []);

  useEffect(() => {
    if (!soundEnabled) return;
    const interval = setInterval(() => {
      if (audioRef.current && audioRef.current.state === "suspended") {
        audioRef.current.resume().catch(() => {});
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [soundEnabled]);

  useEffect(() => {
    const q = query(
      collection(db, "pedidos"),
      where("estado", "in", ["pendiente", "recepcionado", "en_proceso"])
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const data: Pedido[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Pedido, "id">),
          }))
          .sort((a, b) => {
            const ta = a.timestamp?.toMillis() ?? 0;
            const tb = b.timestamp?.toMillis() ?? 0;
            return ta - tb;
          });

        const hasNewDocs =
          !snapshot.metadata.hasPendingWrites &&
          snapshot.docChanges().some((c) => c.type === "added");

        if (prevCountRef.current !== null && hasNewDocs) {
          if (soundEnabledRef.current) playAlert();
          const nuevos = snapshot.docChanges().filter((c) => c.type === "added");
          if (nuevos.length > 0) {
            const d = nuevos[0].doc.data();
            sendNotification(
              "Nuevo pedido!",
              `${d.numeroPedido ?? ""} · ${d.cliente?.nombre ?? ""} · $${fmt(d.total ?? 0)}`
            );
          }
        }
        prevCountRef.current = data.length;

        setPedidos(data);
        setLoading(false);
      },
      (err) => {
        console.error("Error escuchando pedidos:", err);
        setLoading(false);
      }
    );

    return () => unsub();
  }, []);

  useEffect(() => {
    const q = query(
      collection(db, "pedidos"),
      where("estado", "==", "reserva")
    );
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const data: Pedido[] = snapshot.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Pedido, "id">) }))
          .sort((a, b) => (a.fechaReserva ?? "").localeCompare(b.fechaReserva ?? ""));
        setReservas(data);
      },
      (err) => console.error("Error escuchando reservas:", err)
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const q = query(
      collection(db, "pedidos"),
      where("estado", "==", "listo")
    );
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const data: Pedido[] = snapshot.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Pedido, "id">) }))
          .sort((a, b) => {
            const ta = a.timestamp?.toMillis() ?? 0;
            const tb = b.timestamp?.toMillis() ?? 0;
            return tb - ta;
          });
        setHistorial(data);
      },
      (err) => console.error("Error escuchando historial:", err)
    );
    return () => unsub();
  }, []);

  const now = new Date();
  const hoyISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const reservasFiltradas =
    vistaReservas === "hoy"
      ? reservas.filter((r) => r.fechaReserva === hoyISO)
      : reservas;

  const activarReserva = async (pedido: Pedido) => {
    setMarking(pedido.id);
    try {
      await updateDoc(doc(db, "pedidos", pedido.id), { estado: "pendiente" });
    } catch (e) {
      console.error("Error activando reserva:", e);
    }
    setMarking(null);
  };

  const formatPhone = (tel: string) => {
    let d = tel.replace(/\D/g, "");
    if (d.startsWith("549")) return d;
    if (d.startsWith("54")) { d = d.slice(2); }
    if (d.startsWith("0")) { d = d.slice(1); }
    if (d.startsWith("15") && d.length <= 10) { d = `11${d.slice(2)}`; }
    return `549${d}`;
  };

  const eliminarPedido = async (pedido: Pedido) => {
    const numero = pedido.numeroPedido ?? pedido.id.slice(0, 6).toUpperCase();
    if (!window.confirm(`¿Eliminar pedido ${numero}? Esta acción no se puede deshacer y no afectará las métricas.`)) return;
    try {
      await deleteDoc(doc(db, "pedidos", pedido.id));
    } catch (e) {
      console.error("Error eliminando pedido:", e);
    }
  };

  const imprimirComanda = (pedido: Pedido) => {
    const numero = pedido.numeroPedido ?? pedido.id.slice(0, 6).toUpperCase();
    const fecha = pedido.timestamp
      ? new Date(pedido.timestamp.toMillis()).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
      : "";
    const fechaResTxt = pedido.fechaReserva
      ? new Date(pedido.fechaReserva + "T12:00:00").toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" })
      : "";
    const items = pedido.items
      .map((it) => `<tr><td style="text-align:left">${it.cantidad}x ${it.nombre}${it.regalo ? `<br><small style="color:green">🎁 ${it.regalo}</small>` : ""}</td><td style="text-align:right">$${fmt(it.subtotal)}</td></tr>`)
      .join("");
    const abonaLine =
      pedido.pago === "Efectivo" && pedido.abonaCon != null && pedido.abonaCon > 0
        ? `<div class="sub">Abona con $${fmt(pedido.abonaCon)} · Vuelto $${fmt(pedido.abonaCon - pedido.total)}</div>`
        : "";
    const horarioLine =
      pedido.horaReserva
        ? `<div class="sub" style="font-weight:bold;font-size:11px;">Horario ${pedido.tipo === "Delivery" ? "de entrega" : "de retiro"}: ${pedido.horaReserva}hs</div>`
        : "";
    const fechaResLine =
      pedido.fechaReserva && fechaResTxt
        ? `<div class="sub">Fecha: ${fechaResTxt}</div>`
        : "";
    const html = `
      <html><head><title>Comanda ${numero}</title>
      <style>
        @page{margin:5mm;}
        body{font-family:monospace;font-size:12px;width:80mm;margin:0 auto;}
        h2{text-align:center;margin:0 0 4px;}
        .sub{text-align:center;font-size:10px;color:#666;margin-bottom:8px;}
        table{width:100%;border-collapse:collapse;}
        td{padding:2px 0;border-bottom:1px dashed #ccc;}
        .total{font-size:16px;font-weight:bold;text-align:right;margin-top:8px;border-top:2px solid #000;padding-top:4px;}
        .footer{text-align:center;font-size:9px;color:#999;margin-top:12px;}
      </style></head><body>
        <h2>${numero}</h2>
        <div class="sub">${pedido.tipo} · ${fecha}</div>
        ${pedido.pago ? `<div class="sub">${pedido.pago}</div>` : ""}
        ${abonaLine}
        ${fechaResLine}
        ${horarioLine}
        <div class="sub">${pedido.cliente.nombre} · ${pedido.cliente.telefono}</div>
        ${pedido.direccion ? `<div class="sub">${pedido.direccion}</div>` : ""}
        ${pedido.notas ? `<div class="sub">Nota: ${pedido.notas}</div>` : ""}
        <table>${items}</table>
        <div class="total">TOTAL: $${fmt(pedido.total)}</div>
        <div class="footer">No Te Enrolles</div>
      </body></html>
    `;
    const w = window.open("", "_blank", "width=350,height=500");
    if (w) {
      w.document.write(html);
      w.document.close();
      w.focus();
      w.print();
    }
  };

  const cambiarEstado = async (pedido: Pedido, nuevoEstado: string) => {
    setMarking(pedido.id);
    try {
      await updateDoc(doc(db, "pedidos", pedido.id), {
        estado: nuevoEstado,
        [`ts_${nuevoEstado}`]: serverTimestamp(),
      });

      const phone = formatPhone(pedido.cliente.telefono);
      const nombre = pedido.cliente.nombre;
      const numero = pedido.numeroPedido ?? pedido.id.slice(0, 6).toUpperCase();
      let msg = "";

      const total = `$${fmt(pedido.total)}`;

      const linkEstado = `https://www.sushinoteenrolles.com/estado.html?pedido=${numero}`;

      if (nuevoEstado === "recepcionado") {
        msg =
          `Hola ${nombre}! Tu pedido *${numero}* por *${total}* fue recepcionado correctamente. Podes seguir el estado en vivo aca: ${linkEstado} Gracias por elegirnos!`;
      } else if (nuevoEstado === "en_proceso") {
        msg =
          `Hola ${nombre}! Tu pedido *${numero}* por *${total}* ya se esta preparando!`;
      } else if (nuevoEstado === "listo") {
        const linkValoracion = `https://www.sushinoteenrolles.com/estado.html?pedido=${numero}`;
        if (pedido.tipo === "Delivery") {
          msg =
            `Hola ${nombre}! Tu pedido *${numero}* por *${total}* está listo y en breve sale para tu domicilio. Buen provecho! Dejanos tu valoracion aca: ${linkValoracion}`;
        } else {
          msg =
            `Hola ${nombre}! Tu pedido *${numero}* por *${total}* está listo para retirar en 20 minutos. Te esperamos! Dejanos tu valoracion aca: ${linkValoracion}`;
        }
      }

      if (msg) {
        window.open(
          `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`,
          "_blank"
        );
      }
    } catch (e) {
      console.error("Error actualizando pedido:", e);
    }
    setMarking(null);
  };

  /* auto-refresh timeAgo */
  const [, setTick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setTick((t) => t + 1), 30000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="min-h-screen bg-brand-dark p-4 md:p-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Cocina</h1>
          <p className="text-sm text-white/60">
            {pedidos.filter((p) => p.estado === "pendiente").length} nuevo{pedidos.filter((p) => p.estado === "pendiente").length !== 1 && "s"}
            {" · "}
            {pedidos.filter((p) => p.estado === "recepcionado").length} recepcionado{pedidos.filter((p) => p.estado === "recepcionado").length !== 1 && "s"}
            {" · "}
            {pedidos.filter((p) => p.estado === "en_proceso").length} en proceso
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playAlert();
            }}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              soundEnabled
                ? "bg-green-500/20 text-green-400"
                : "border border-white/20 text-white/50"
            }`}
          >
            {soundEnabled ? "🔔 Sonido ON" : "🔕 Sonido OFF"}
          </button>
          <button
            onClick={requestNotifPermission}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              notifPermission === "granted"
                ? "bg-blue-500/20 text-blue-400"
                : notifPermission === "denied"
                ? "border border-red-500/30 text-red-400"
                : "border border-white/20 text-white/50"
            }`}
          >
            {notifPermission === "granted" ? "🔔 Notif. ON" : notifPermission === "denied" ? "🚫 Notif. bloqueadas" : "📲 Activar notif."}
          </button>
          <span className="relative flex h-3 w-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-green-500" />
          </span>
          <span className="text-xs text-white/60">En vivo</span>
        </div>
      </header>

      {loading && (
        <p className="text-center text-sm text-white/50">
          Cargando pedidos...
        </p>
      )}

      {!loading && pedidos.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-3 py-20">
          <p className="text-lg font-semibold text-white/40">
            No hay pedidos activos
          </p>
          <p className="text-sm text-white/30">
            Los nuevos pedidos aparecen automáticamente
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {pedidos.map((pedido) => (
          <div
            key={pedido.id}
            className={`flex flex-col rounded-2xl border p-5 ${
              pedido.estado === "en_proceso"
                ? "border-yellow-500/40 bg-yellow-500/5"
                : pedido.estado === "recepcionado"
                ? "border-blue-500/40 bg-blue-500/5"
                : "border-white/10 bg-white/5"
            }`}
          >
            {/* estado + número */}
            <div className="mb-2 flex items-center justify-between">
              {pedido.numeroPedido && (
                <p className="text-xs font-bold tracking-widest text-brand-cyan">
                  {pedido.numeroPedido}
                </p>
              )}
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  pedido.estado === "en_proceso"
                    ? "bg-yellow-500/20 text-yellow-400"
                    : pedido.estado === "recepcionado"
                    ? "bg-blue-500/20 text-blue-400"
                    : "bg-white/10 text-white/50"
                }`}
              >
                {pedido.estado === "en_proceso" ? "En proceso" : pedido.estado === "recepcionado" ? "Recepcionado" : "Nuevo"}
              </span>
              {pedido.timestamp && (
                <span className="text-[10px] text-white/30">
                  hace {Math.max(1, Math.round((Date.now() - pedido.timestamp.toMillis()) / 60000))} min
                </span>
              )}
            </div>
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <p className="text-lg font-bold">{pedido.cliente.nombre}</p>
                <p className="text-xs text-white/50">
                  {pedido.cliente.telefono}
                </p>
              </div>
              <div className="text-right">
                <span
                  className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${
                    pedido.tipo === "Delivery"
                      ? "bg-orange-500/20 text-orange-400"
                      : "bg-brand-cyan/20 text-brand-cyan"
                  }`}
                >
                  {pedido.tipo}
                </span>
                {pedido.horaReserva && (
                  <span className="inline-block rounded-full bg-yellow-500/20 px-3 py-1 text-xs font-semibold text-yellow-400">
                    {pedido.horaReserva}hs
                  </span>
                )}
                {pedido.timestamp && (
                  <p className="mt-1 text-[11px] text-white/40">
                    {timeAgo(pedido.timestamp)}
                  </p>
                )}
              </div>
            </div>

            {/* dirección */}
            {pedido.direccion && (
              <p className="mb-3 rounded-xl bg-orange-500/10 px-3 py-2 text-xs text-orange-300">
                📍 {pedido.direccion}
              </p>
            )}

            {/* items */}
            <div className="mb-4 flex-1 space-y-2">
              {pedido.items.map((item, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-bold">
                      {item.cantidad}
                    </span>
                    <div>
                      <span className="text-sm font-semibold">{item.nombre}</span>
                      {item.regalo && (
                        <span className="ml-2 rounded-full bg-green-500/20 px-2 py-0.5 text-[10px] font-bold text-green-400">
                          🎁 {item.regalo}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-xs text-white/50">
                    ${fmt(item.subtotal)}
                  </span>
                </div>
              ))}
            </div>

            {/* notas */}
            {pedido.notas && (
              <p className="mb-4 rounded-xl bg-yellow-500/10 px-3 py-2 text-xs text-yellow-300">
                📝 {pedido.notas}
              </p>
            )}

            {/* footer */}
            <div className="mb-4 flex items-center justify-between border-t border-white/10 pt-3">
              <div className="space-y-1">
                <span className="text-xs text-white/50">{pedido.pago}</span>
                {pedido.abonaCon && pedido.abonaCon > 0 && (
                  <div className="flex gap-3 text-xs">
                    <span className="text-white/70">Abona con <span className="font-bold text-white">${fmt(pedido.abonaCon)}</span></span>
                    <span className="text-green-400 font-bold">Vuelto: ${fmt(pedido.abonaCon - pedido.total)}</span>
                  </div>
                )}
              </div>
              <span className="text-lg font-bold text-brand-cyan">
                ${fmt(pedido.total)}
              </span>
            </div>

            {/* acciones */}
            {pedido.estado === "pendiente" && (
              <button
                onClick={() => cambiarEstado(pedido, "recepcionado")}
                disabled={marking === pedido.id}
                className="w-full rounded-2xl bg-blue-500 py-4 text-lg font-bold text-white shadow-lg transition-all hover:bg-blue-400 active:scale-[0.98] disabled:opacity-50"
              >
                {marking === pedido.id ? "..." : "📋 RECEPCIONADO"}
              </button>
            )}
            {pedido.estado === "recepcionado" && (
              <button
                onClick={() => cambiarEstado(pedido, "en_proceso")}
                disabled={marking === pedido.id}
                className="w-full rounded-2xl bg-yellow-500 py-4 text-lg font-bold text-brand-dark shadow-lg transition-all hover:bg-yellow-400 active:scale-[0.98] disabled:opacity-50"
              >
                {marking === pedido.id ? "..." : "🔥 EN PROCESO"}
              </button>
            )}
            {pedido.estado === "en_proceso" && (
              <button
                onClick={() => cambiarEstado(pedido, "listo")}
                disabled={marking === pedido.id}
                className="w-full rounded-2xl bg-green-500 py-4 text-lg font-bold text-white shadow-lg transition-all hover:bg-green-400 active:scale-[0.98] disabled:opacity-50"
              >
                {marking === pedido.id ? "..." : "✓ TERMINADO"}
              </button>
            )}

            <div className="flex gap-2">
              <button
                onClick={() => imprimirComanda(pedido)}
                className="flex-1 rounded-2xl border border-white/20 py-3 text-sm font-semibold text-white/60 transition-colors hover:border-white/50 hover:text-white"
              >
                🖨 Imprimir
              </button>
              <button
                onClick={() => eliminarPedido(pedido)}
                className="rounded-2xl border border-red-500/30 px-4 py-3 text-sm font-semibold text-red-400 transition-colors hover:bg-red-500/10"
              >
                🗑
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* ─── Sección Reservas ─── */}
      <div className="mt-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold text-purple-400">
            Reservas
            <span className="ml-2 text-sm font-normal text-white/40">
              ({reservasFiltradas.length})
            </span>
          </h2>
          <div className="flex gap-2">
            <button
              onClick={() => setVistaReservas("hoy")}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                vistaReservas === "hoy"
                  ? "bg-purple-500/20 text-purple-400"
                  : "border border-white/20 text-white/50"
              }`}
            >
              Hoy
            </button>
            <button
              onClick={() => setVistaReservas("todo")}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                vistaReservas === "todo"
                  ? "bg-purple-500/20 text-purple-400"
                  : "border border-white/20 text-white/50"
              }`}
            >
              Todas
            </button>
          </div>
        </div>

        {reservasFiltradas.length === 0 && (
          <p className="text-sm text-white/30">
            {vistaReservas === "hoy"
              ? "No hay reservas para hoy"
              : "No hay reservas pendientes"}
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {reservasFiltradas.map((r) => (
            <div
              key={r.id}
              className="flex flex-col rounded-2xl border border-purple-500/30 bg-purple-500/5 p-5"
            >
              <div className="mb-2 flex items-center justify-between">
                {r.numeroPedido && (
                  <p className="text-xs font-bold tracking-widest text-purple-400">
                    {r.numeroPedido}
                  </p>
                )}
                {r.fechaReserva && (
                  <span className="rounded-full bg-purple-500/20 px-2.5 py-0.5 text-[10px] font-bold text-purple-400">
                    {new Date(r.fechaReserva + "T12:00:00").toLocaleDateString("es-AR", {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                    })}
                    {r.horaReserva && ` · ${r.horaReserva}hs`}
                  </span>
                )}
              </div>

              <div className="mb-4 flex items-start justify-between gap-2">
                <div>
                  <p className="text-lg font-bold">{r.cliente.nombre}</p>
                  <p className="text-xs text-white/50">{r.cliente.telefono}</p>
                </div>
                <span
                  className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${
                    r.tipo === "Delivery"
                      ? "bg-orange-500/20 text-orange-400"
                      : "bg-brand-cyan/20 text-brand-cyan"
                  }`}
                >
                  {r.tipo}
                </span>
              </div>

              {r.direccion && (
                <p className="mb-3 rounded-xl bg-orange-500/10 px-3 py-2 text-xs text-orange-300">
                  📍 {r.direccion}
                </p>
              )}

              <div className="mb-4 flex-1 space-y-2">
                {r.items.map((item, i) => (
                  <div key={i} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-bold">
                        {item.cantidad}
                      </span>
                      <span className="text-sm font-semibold">{item.nombre}</span>
                    </div>
                    <span className="text-xs text-white/50">${fmt(item.subtotal)}</span>
                  </div>
                ))}
              </div>

              {r.notas && (
                <p className="mb-4 rounded-xl bg-yellow-500/10 px-3 py-2 text-xs text-yellow-300">
                  📝 {r.notas}
                </p>
              )}

              <div className="mb-4 flex items-center justify-between border-t border-white/10 pt-3">
                <span className="text-xs text-white/50">{r.pago}</span>
                <span className="text-lg font-bold text-purple-400">${fmt(r.total)}</span>
              </div>

              <button
                onClick={() => activarReserva(r)}
                disabled={marking === r.id}
                className="w-full rounded-2xl bg-purple-500 py-4 text-lg font-bold text-white shadow-lg transition-all hover:bg-purple-400 active:scale-[0.98] disabled:opacity-50"
              >
                {marking === r.id ? "..." : "▶ ACTIVAR PEDIDO"}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* ─── Historial ─── */}
      <div className="mt-10">
        <div className="mb-4 flex items-center justify-between">
          <button
            onClick={() => setShowHistorial((s) => !s)}
            className="flex items-center gap-2 text-xl font-bold text-green-400"
          >
            Historial
            <span className="text-sm font-normal text-white/40">
              ({historial.length})
            </span>
            <span className="text-sm text-white/30">
              {showHistorial ? "▲" : "▼"}
            </span>
          </button>
          {showHistorial && (
            <div className="flex gap-2">
              <button
                onClick={() => setVistaHistorial("hoy")}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  vistaHistorial === "hoy"
                    ? "bg-green-500/20 text-green-400"
                    : "border border-white/20 text-white/50"
                }`}
              >
                Hoy
              </button>
              <button
                onClick={() => setVistaHistorial("todo")}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  vistaHistorial === "todo"
                    ? "bg-green-500/20 text-green-400"
                    : "border border-white/20 text-white/50"
                }`}
              >
                Todos
              </button>
            </div>
          )}
        </div>

        {showHistorial && (
          <>
            {(() => {
              const hoyStart = new Date();
              hoyStart.setHours(0, 0, 0, 0);
              const filtrado = vistaHistorial === "hoy"
                ? historial.filter((p) => p.timestamp && p.timestamp.toMillis() >= hoyStart.getTime())
                : historial;

              const tiempos = filtrado
                .filter((p) => p.timestamp && p.ts_listo)
                .map((p) => Math.round((p.ts_listo!.toMillis() - p.timestamp!.toMillis()) / 60000));
              const tiempoPromedio = tiempos.length > 0 ? Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length) : 0;
              const tiempoMin = tiempos.length > 0 ? Math.min(...tiempos) : 0;
              const tiempoMax = tiempos.length > 0 ? Math.max(...tiempos) : 0;

              return (
              <>
              {tiempos.length > 0 && (
                <div className="mb-4 flex gap-4 rounded-2xl border border-white/10 bg-white/5 p-4">
                  <div className="flex-1 text-center">
                    <p className="text-[10px] text-white/40">Promedio</p>
                    <p className="text-lg font-bold text-green-400">{tiempoPromedio} min</p>
                  </div>
                  <div className="flex-1 text-center">
                    <p className="text-[10px] text-white/40">Más rápido</p>
                    <p className="text-lg font-bold">{tiempoMin} min</p>
                  </div>
                  <div className="flex-1 text-center">
                    <p className="text-[10px] text-white/40">Más lento</p>
                    <p className="text-lg font-bold">{tiempoMax} min</p>
                  </div>
                  <div className="flex-1 text-center">
                    <p className="text-[10px] text-white/40">Pedidos</p>
                    <p className="text-lg font-bold">{tiempos.length}</p>
                  </div>
                </div>
              )}
              {filtrado.length === 0 && (
                <p className="text-sm text-white/30">
                  {vistaHistorial === "hoy" ? "No hay pedidos terminados hoy" : "No hay pedidos terminados"}
                </p>
              )}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtrado.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col rounded-2xl border border-green-500/20 bg-green-500/5 p-5 opacity-70"
                >
                  <div className="mb-2 flex items-center justify-between">
                    {p.numeroPedido && (
                      <p className="text-xs font-bold tracking-widest text-green-400">
                        {p.numeroPedido}
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      {p.timestamp && (
                        <span className="text-[10px] text-white/40">
                          {new Date(p.timestamp.toMillis()).toLocaleDateString("es-AR", { day: "numeric", month: "short" })}
                          {" "}
                          {new Date(p.timestamp.toMillis()).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      )}
                      <span className="rounded-full bg-green-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-green-400">
                        Terminado
                      </span>
                    </div>
                  </div>
                  <div className="mb-4 flex items-start justify-between gap-2">
                    <div>
                      <p className="text-lg font-bold">{p.cliente.nombre}</p>
                      <p className="text-xs text-white/50">{p.cliente.telefono}</p>
                    </div>
                    <span
                      className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${
                        p.tipo === "Delivery"
                          ? "bg-orange-500/20 text-orange-400"
                          : "bg-brand-cyan/20 text-brand-cyan"
                      }`}
                    >
                      {p.tipo}
                    </span>
                  </div>
                  {p.direccion && (
                    <p className="mb-3 rounded-xl bg-orange-500/10 px-3 py-2 text-xs text-orange-300">
                      📍 {p.direccion}
                    </p>
                  )}
                  <div className="mb-4 flex-1 space-y-2">
                    {p.items.map((item, i) => (
                      <div key={i} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-bold">
                            {item.cantidad}
                          </span>
                          <span className="text-sm font-semibold">{item.nombre}</span>
                        </div>
                        <span className="text-xs text-white/50">${fmt(item.subtotal)}</span>
                      </div>
                    ))}
                  </div>
                  {p.notas && (
                    <p className="mb-4 rounded-xl bg-yellow-500/10 px-3 py-2 text-xs text-yellow-300">
                      📝 {p.notas}
                    </p>
                  )}
                  <div className="flex items-center justify-between border-t border-white/10 pt-3">
                    <div>
                      <span className="text-xs text-white/50">{p.pago}</span>
                      {p.timestamp && p.ts_listo && (
                        <span className="ml-2 text-[10px] text-white/30">
                          {Math.round((p.ts_listo.toMillis() - p.timestamp.toMillis()) / 60000)} min total
                        </span>
                      )}
                    </div>
                    <span className="text-lg font-bold text-green-400">${fmt(p.total)}</span>
                  </div>
                  <button
                    onClick={() => eliminarPedido(p)}
                    className="mt-2 w-full rounded-xl border border-red-500/20 py-1.5 text-xs text-red-400/60 transition-colors hover:bg-red-500/10 hover:text-red-400"
                  >
                    Eliminar
                  </button>
                </div>
              ))}
            </div>
              </>
              );
            })()}
          </>
        )}
      </div>
    </div>
  );
}
