"use client";

import { useState, useEffect } from "react";
import { db } from "../lib/firebase";
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  serverTimestamp,
  getDocs,
  type Timestamp,
} from "firebase/firestore";

interface PedidoItem {
  nombre: string;
  cantidad: number;
  subtotal: number;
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
}

function fmt(n: number) {
  return n.toLocaleString("es-AR");
}

const ESTADOS = [
  { key: "reserva", label: "Reservado", color: "bg-purple-500", icon: "📅" },
  { key: "pendiente", label: "Recibido", color: "bg-white/20", icon: "📩" },
  { key: "recepcionado", label: "Recepcionado", color: "bg-blue-500", icon: "📋" },
  { key: "en_proceso", label: "En preparación", color: "bg-yellow-500", icon: "🔥" },
  { key: "listo", label: "Listo", color: "bg-green-500", icon: "✅" },
];

function estadoIdx(estado: string) {
  return ESTADOS.findIndex((e) => e.key === estado);
}

export default function EstadoPage() {
  const [codigo, setCodigo] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [notFound, setNotFound] = useState(false);

  const [stars, setStars] = useState(0);
  const [comentario, setComentario] = useState("");
  const [enviandoResena, setEnviandoResena] = useState(false);
  const [resenaEnviada, setResenaEnviada] = useState(false);
  const [yaReseno, setYaReseno] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const p = params.get("pedido");
    if (p) {
      setCodigo(p.toUpperCase());
      setBuscando(true);
    }
  }, []);

  useEffect(() => {
    if (!buscando || !codigo.trim()) return;

    const q = query(
      collection(db, "pedidos"),
      where("numeroPedido", "==", codigo.trim().toUpperCase())
    );

    const unsub = onSnapshot(q, (snap) => {
      if (snap.empty) {
        setPedido(null);
        setNotFound(true);
      } else {
        const d = snap.docs[0];
        setPedido({ id: d.id, ...(d.data() as Omit<Pedido, "id">) });
        setNotFound(false);
      }
    });

    return () => unsub();
  }, [buscando, codigo]);

  useEffect(() => {
    if (!pedido?.numeroPedido) return;
    getDocs(query(collection(db, "resenas"), where("numeroPedido", "==", pedido.numeroPedido)))
      .then((snap) => { if (!snap.empty) setYaReseno(true); });
  }, [pedido?.numeroPedido]);

  const enviarResena = async () => {
    if (!pedido?.numeroPedido || stars === 0) return;
    setEnviandoResena(true);
    try {
      await addDoc(collection(db, "resenas"), {
        numeroPedido: pedido.numeroPedido,
        estrellas: stars,
        comentario: comentario.trim(),
        cliente: pedido.cliente?.nombre ?? "",
        timestamp: serverTimestamp(),
      });
      setResenaEnviada(true);
    } catch (e) {
      console.error("Error enviando reseña:", e);
    }
    setEnviandoResena(false);
  };

  const handleBuscar = () => {
    if (!codigo.trim()) return;
    setNotFound(false);
    setPedido(null);
    setBuscando(true);
  };

  const idx = pedido ? estadoIdx(pedido.estado) : -1;

  return (
    <div className="flex min-h-screen flex-col items-center bg-brand-dark px-4 py-10">
      <h1 className="mb-2 text-2xl font-bold">Estado de tu pedido</h1>
      <p className="mb-8 text-sm text-white/50">Ingresá tu número de pedido para ver el estado en tiempo real</p>

      <div className="flex w-full max-w-sm gap-2">
        <input
          value={codigo}
          onChange={(e) => { setCodigo(e.target.value.toUpperCase()); setBuscando(false); setNotFound(false); }}
          onKeyDown={(e) => e.key === "Enter" && handleBuscar()}
          placeholder="Ej: NTE-1234"
          className="flex-1 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-center text-lg font-bold tracking-widest text-white placeholder:text-white/30 focus:border-brand-cyan focus:outline-none"
        />
        <button
          onClick={handleBuscar}
          className="rounded-xl bg-brand-cyan px-5 py-3 text-sm font-semibold text-brand-dark"
        >
          Buscar
        </button>
      </div>

      {notFound && (
        <div className="mt-8 rounded-2xl border border-red-500/30 bg-red-500/10 px-6 py-4 text-center">
          <p className="text-sm text-red-300">No se encontró el pedido <span className="font-bold">{codigo}</span></p>
          <p className="mt-1 text-xs text-red-300/60">Verificá el número e intentá de nuevo</p>
        </div>
      )}

      {pedido && (
        <div className="mt-8 w-full max-w-sm space-y-6">
          {/* Header */}
          <div className="text-center">
            <p className="text-xs text-white/50">Pedido</p>
            <p className="text-2xl font-bold text-brand-cyan">{pedido.numeroPedido}</p>
            <p className="mt-1 text-sm text-white/50">
              {pedido.tipo}
              {pedido.esReserva && pedido.fechaReserva && (
                <span> · Reserva para {new Date(pedido.fechaReserva + "T12:00:00").toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "short" })}
                  {pedido.horaReserva && ` ${pedido.horaReserva}hs`}
                </span>
              )}
            </p>
          </div>

          {/* Progress */}
          <div className="space-y-3">
            {ESTADOS.filter((e) => {
              if (pedido.estado === "reserva") return true;
              return e.key !== "reserva";
            }).map((e, i) => {
              const current = estadoIdx(pedido.estado);
              const thisIdx = estadoIdx(e.key);
              const done = thisIdx <= current;
              const active = thisIdx === current;

              return (
                <div key={e.key} className="flex items-center gap-3">
                  <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg transition-all ${
                    active ? `${e.color} scale-110 shadow-lg` : done ? `${e.color} opacity-60` : "bg-white/10 opacity-30"
                  }`}>
                    {e.icon}
                  </div>
                  <div className="flex-1">
                    <p className={`text-sm font-semibold ${active ? "text-white" : done ? "text-white/60" : "text-white/25"}`}>
                      {e.label}
                    </p>
                  </div>
                  {active && (
                    <span className="relative flex h-3 w-3">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
                      <span className="relative inline-flex h-3 w-3 rounded-full bg-green-500" />
                    </span>
                  )}
                  {done && !active && (
                    <span className="text-xs text-white/40">✓</span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Detalle */}
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
            <div className="space-y-2">
              {pedido.items.map((item, i) => (
                <div key={i} className="flex items-center justify-between text-sm">
                  <span>
                    <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-xs font-bold">
                      {item.cantidad}
                    </span>
                    {item.nombre}
                  </span>
                  <span className="text-white/50">${fmt(item.subtotal)}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-white/10 pt-3">
              <span className="text-xs text-white/50">{pedido.pago}</span>
              <span className="text-lg font-bold text-brand-cyan">${fmt(pedido.total)}</span>
            </div>
          </div>

          {pedido.direccion && (
            <p className="rounded-xl bg-orange-500/10 px-3 py-2 text-center text-xs text-orange-300">
              📍 {pedido.direccion}
            </p>
          )}

          {/* Reseña */}
          {pedido.estado === "listo" && !yaReseno && !resenaEnviada && (
            <div className="rounded-2xl border border-yellow-500/20 bg-yellow-500/5 p-5 space-y-3">
              <p className="text-center text-sm font-semibold">¿Cómo fue tu experiencia?</p>
              <div className="flex justify-center gap-2">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button key={s} onClick={() => setStars(s)}
                    className={`text-3xl transition-transform ${s <= stars ? "scale-110" : "opacity-30 grayscale"}`}>
                    ⭐
                  </button>
                ))}
              </div>
              {stars > 0 && (
                <>
                  <textarea
                    value={comentario}
                    onChange={(e) => setComentario(e.target.value)}
                    placeholder="Contanos tu experiencia (opcional)"
                    rows={2}
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-brand-cyan focus:outline-none resize-none"
                  />
                  <button
                    onClick={enviarResena}
                    disabled={enviandoResena}
                    className="w-full rounded-xl bg-yellow-500 py-2.5 text-sm font-semibold text-brand-dark disabled:opacity-50"
                  >
                    {enviandoResena ? "Enviando..." : "Enviar valoración"}
                  </button>
                </>
              )}
            </div>
          )}

          {(resenaEnviada || (pedido.estado === "listo" && yaReseno)) && (
            <div className="rounded-2xl border border-green-500/20 bg-green-500/5 p-4 text-center">
              <p className="text-sm font-semibold text-green-400">¡Gracias por tu valoración!</p>
              <p className="text-xs text-white/40 mt-1">Tu opinión nos ayuda a mejorar</p>
            </div>
          )}

          <p className="text-center text-[10px] text-white/30">
            Esta página se actualiza automáticamente en tiempo real
          </p>
        </div>
      )}

      <a href="/" className="mt-10 text-xs text-white/40 hover:text-white/60">
        ← Volver al menú
      </a>
    </div>
  );
}
