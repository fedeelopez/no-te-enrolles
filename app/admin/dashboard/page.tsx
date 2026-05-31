"use client";

import { useEffect, useState, useMemo } from "react";
import { db } from "../../lib/firebase";
import { collection, getDocs, type Timestamp } from "firebase/firestore";

const ADMIN_PASS = "noteenrolles2026";

interface Resena {
  id: string;
  numeroPedido: string;
  estrellas: number;
  comentario: string;
  cliente: string;
  timestamp: Timestamp | null;
}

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
  timestamp: Timestamp | null;
}

function fmt(n: number) {
  return n.toLocaleString("es-AR");
}

function dateKey(ts: Timestamp | null) {
  if (!ts) return "";
  const d = new Date(ts.toMillis());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dateLabel(iso: string) {
  if (!iso) return "";
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" });
}

export default function DashboardPage() {
  const [authed, setAuthed] = useState(false);
  const [pass, setPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [resenas, setResenas] = useState<Resena[]>([]);
  const [loading, setLoading] = useState(true);
  const [rango, setRango] = useState<"hoy" | "semana" | "mes" | "todo" | "fecha" | "rango_fechas">("hoy");
  const [fechaElegida, setFechaElegida] = useState("");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined" && sessionStorage.getItem("admin_auth") === "1") {
      setAuthed(true);
    }
  }, []);

  useEffect(() => {
    if (!authed) return;
    Promise.all([
      getDocs(collection(db, "pedidos")),
      getDocs(collection(db, "resenas")),
    ]).then(([pedSnap, resSnap]) => {
      setPedidos(pedSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Pedido, "id">) })));
      setResenas(
        resSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Resena, "id">) }))
          .sort((a, b) => (b.timestamp?.toMillis() ?? 0) - (a.timestamp?.toMillis() ?? 0))
      );
      setLoading(false);
    });
  }, [authed]);

  const hoy = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  const hace7 = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  const hace30 = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  const filtrados = useMemo(() => {
    return pedidos.filter((p) => {
      const dk = dateKey(p.timestamp);
      if (!dk) return rango === "todo";
      if (rango === "hoy") return dk === hoy;
      if (rango === "semana") return dk >= hace7;
      if (rango === "mes") return dk >= hace30;
      if (rango === "fecha") return dk === fechaElegida;
      if (rango === "rango_fechas") return dk >= fechaDesde && dk <= fechaHasta;
      return true;
    });
  }, [pedidos, rango, hoy, hace7, hace30, fechaElegida, fechaDesde, fechaHasta]);

  const completados = filtrados.filter((p) => p.estado === "listo");
  const totalVentas = completados.reduce((s, p) => s + p.total, 0);
  const ticketPromedio = completados.length > 0 ? Math.round(totalVentas / completados.length) : 0;
  const delivery = completados.filter((p) => p.tipo === "Delivery").length;
  const takeaway = completados.filter((p) => p.tipo === "Take Away").length;
  const efectivo = completados.filter((p) => p.pago === "Efectivo").length;
  const transferencia = completados.filter((p) => p.pago === "Transferencia").length;

  const productosRanking = useMemo(() => {
    const map = new Map<string, { nombre: string; cantidad: number; total: number }>();
    completados.forEach((p) => {
      p.items.forEach((item) => {
        const prev = map.get(item.nombre) ?? { nombre: item.nombre, cantidad: 0, total: 0 };
        map.set(item.nombre, { nombre: item.nombre, cantidad: prev.cantidad + item.cantidad, total: prev.total + item.subtotal });
      });
    });
    return Array.from(map.values()).sort((a, b) => b.cantidad - a.cantidad);
  }, [completados]);

  const ventasPorDia = useMemo(() => {
    const map = new Map<string, number>();
    completados.forEach((p) => {
      const dk = dateKey(p.timestamp);
      if (dk) map.set(dk, (map.get(dk) ?? 0) + p.total);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7);
  }, [completados]);

  const maxVenta = Math.max(...ventasPorDia.map(([, v]) => v), 1);

  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-brand-dark p-4">
        <div className="w-full max-w-xs space-y-4 rounded-2xl border border-white/10 bg-white/5 p-6">
          <h1 className="text-center text-xl font-bold">Dashboard</h1>
          <div className="relative">
            <input
              type={showPass ? "text" : "password"}
              placeholder="Contraseña"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && pass === ADMIN_PASS && setAuthed(true)}
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 pr-10 text-sm text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none"
            />
            <button type="button" onClick={() => setShowPass((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-white/40 hover:text-white/70">
              {showPass ? "Ocultar" : "Ver"}
            </button>
          </div>
          <button onClick={() => pass === ADMIN_PASS && setAuthed(true)} className="w-full rounded-xl bg-brand-cyan py-2 text-sm font-semibold text-brand-dark">
            Ingresar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-brand-dark p-4 md:p-6">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-sm text-white/60">{completados.length} pedido{completados.length !== 1 && "s"} completado{completados.length !== 1 && "s"}</p>
        </div>
        <div className="flex gap-2">
          <a href="/admin.html" className="rounded-full border border-white/20 px-3 py-1.5 text-xs text-white/60 hover:border-white/50">
            Productos
          </a>
          <a href="/cocina.html" className="rounded-full border border-white/20 px-3 py-1.5 text-xs text-white/60 hover:border-white/50">
            Cocina
          </a>
        </div>
      </header>

      {/* Filtro de rango */}
      <div className="mb-4 flex flex-wrap gap-2">
        {(["hoy", "semana", "mes", "todo", "fecha", "rango_fechas"] as const).map((r) => (
          <button key={r} onClick={() => setRango(r)}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${rango === r ? "bg-brand-cyan text-brand-dark" : "border border-white/20 text-white/50"}`}>
            {r === "hoy" ? "Hoy" : r === "semana" ? "7 días" : r === "mes" ? "30 días" : r === "todo" ? "Todo" : r === "fecha" ? "Fecha" : "Rango"}
          </button>
        ))}
      </div>
      {rango === "fecha" && (
        <div className="mb-6 flex items-center gap-2">
          <input type="date" value={fechaElegida} onChange={(e) => setFechaElegida(e.target.value)}
            className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white focus:border-brand-cyan focus:outline-none" />
          {fechaElegida && (
            <span className="text-xs text-white/40">
              {new Date(fechaElegida + "T12:00:00").toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}
            </span>
          )}
        </div>
      )}
      {rango === "rango_fechas" && (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <span className="text-xs text-white/40">Desde</span>
          <input type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)}
            className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white focus:border-brand-cyan focus:outline-none" />
          <span className="text-xs text-white/40">Hasta</span>
          <input type="date" value={fechaHasta} onChange={(e) => setFechaHasta(e.target.value)}
            className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white focus:border-brand-cyan focus:outline-none" />
        </div>
      )}

      {loading ? (
        <p className="text-center text-sm text-white/50">Cargando datos...</p>
      ) : (
        <>
          {/* KPIs */}
          <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
              <p className="text-xs text-white/50">Ventas totales</p>
              <p className="mt-1 text-3xl font-bold text-brand-cyan">${fmt(totalVentas)}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
              <p className="text-xs text-white/50">Pedidos</p>
              <p className="mt-1 text-3xl font-bold">{completados.length}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
              <p className="text-xs text-white/50">Ticket promedio</p>
              <p className="mt-1 text-3xl font-bold">${fmt(ticketPromedio)}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
              <p className="text-xs text-white/50">Pendientes ahora</p>
              <p className="mt-1 text-3xl font-bold text-yellow-400">
                {filtrados.filter((p) => p.estado !== "listo").length}
              </p>
            </div>
          </div>

          {/* Gráfico de barras */}
          {ventasPorDia.length > 1 && (
            <div className="mb-8 rounded-2xl border border-white/10 bg-white/5 p-5">
              <p className="mb-4 text-xs font-semibold text-white/50">Ventas por día</p>
              <div className="flex items-end gap-2" style={{ height: 120 }}>
                {ventasPorDia.map(([dia, total]) => (
                  <div key={dia} className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[10px] text-white/50">${fmt(total)}</span>
                    <div
                      className="w-full rounded-t-lg bg-brand-cyan/60"
                      style={{ height: `${(total / maxVenta) * 100}%`, minHeight: 4 }}
                    />
                    <span className="text-[9px] text-white/40">{dateLabel(dia)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-6 md:grid-cols-2">
            {/* Tipo de pedido */}
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
              <p className="mb-3 text-xs font-semibold text-white/50">Tipo de pedido</p>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm">Take Away</span>
                  <span className="text-sm font-bold">{takeaway}</span>
                </div>
                <div className="h-2 rounded-full bg-white/10">
                  <div className="h-2 rounded-full bg-brand-cyan" style={{ width: `${completados.length ? (takeaway / completados.length) * 100 : 0}%` }} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm">Delivery</span>
                  <span className="text-sm font-bold">{delivery}</span>
                </div>
                <div className="h-2 rounded-full bg-white/10">
                  <div className="h-2 rounded-full bg-orange-400" style={{ width: `${completados.length ? (delivery / completados.length) * 100 : 0}%` }} />
                </div>
              </div>
            </div>

            {/* Medio de pago */}
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
              <p className="mb-3 text-xs font-semibold text-white/50">Medio de pago</p>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm">Efectivo</span>
                  <span className="text-sm font-bold">{efectivo}</span>
                </div>
                <div className="h-2 rounded-full bg-white/10">
                  <div className="h-2 rounded-full bg-green-400" style={{ width: `${completados.length ? (efectivo / completados.length) * 100 : 0}%` }} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm">Transferencia</span>
                  <span className="text-sm font-bold">{transferencia}</span>
                </div>
                <div className="h-2 rounded-full bg-white/10">
                  <div className="h-2 rounded-full bg-purple-400" style={{ width: `${completados.length ? (transferencia / completados.length) * 100 : 0}%` }} />
                </div>
              </div>
            </div>

            {/* Ranking de productos */}
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5 md:col-span-2">
              <p className="mb-3 text-xs font-semibold text-white/50">Productos más vendidos</p>
              <div className="space-y-2">
                {productosRanking.slice(0, 10).map((p, i) => (
                  <div key={p.nombre} className="flex items-center gap-3">
                    <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${i < 3 ? "bg-brand-cyan text-brand-dark" : "bg-white/10"}`}>
                      {i + 1}
                    </span>
                    <span className="flex-1 truncate text-sm">{p.nombre}</span>
                    <span className="text-xs text-white/50">{p.cantidad} vendido{p.cantidad !== 1 && "s"}</span>
                    <span className="text-sm font-bold">${fmt(p.total)}</span>
                  </div>
                ))}
                {productosRanking.length === 0 && <p className="text-sm text-white/30">Sin datos</p>}
              </div>
            </div>
          </div>

          {/* Valoraciones */}
          <div className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-5">
            <div className="mb-4 flex items-center justify-between">
              <p className="text-xs font-semibold text-white/50">Valoraciones de clientes</p>
              {resenas.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-2xl font-bold text-yellow-400">
                    {(resenas.reduce((s, r) => s + r.estrellas, 0) / resenas.length).toFixed(1)}
                  </span>
                  <div>
                    <div className="flex gap-0.5">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <span key={s} className={`text-sm ${s <= Math.round(resenas.reduce((sum, r) => sum + r.estrellas, 0) / resenas.length) ? "" : "opacity-20 grayscale"}`}>⭐</span>
                      ))}
                    </div>
                    <p className="text-[10px] text-white/40">{resenas.length} reseña{resenas.length !== 1 && "s"}</p>
                  </div>
                </div>
              )}
            </div>

            {resenas.length === 0 ? (
              <p className="text-sm text-white/30">Aún no hay valoraciones</p>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {resenas.slice(0, 20).map((r) => (
                  <div key={r.id} className="rounded-xl border border-white/5 bg-white/5 p-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="flex gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <span key={s} className={`text-xs ${s <= r.estrellas ? "" : "opacity-20 grayscale"}`}>⭐</span>
                          ))}
                        </div>
                        <span className="text-xs font-semibold">{r.cliente}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-white/30">{r.numeroPedido}</span>
                        {r.timestamp && (
                          <span className="ml-2 text-[10px] text-white/20">
                            {new Date(r.timestamp.toMillis()).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" })}
                          </span>
                        )}
                      </div>
                    </div>
                    {r.comentario && (
                      <p className="mt-2 text-xs text-white/60">{r.comentario}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
