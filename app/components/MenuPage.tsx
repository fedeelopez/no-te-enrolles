"use client";

import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { db } from "../lib/firebase";
import { collection, addDoc, serverTimestamp, getDocs, doc, getDoc } from "firebase/firestore";

export interface Variant {
  name: string;
  description: string;
  price: number;
  image?: string;
  activo?: boolean;
  regalo?: string;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  variants: Variant[];
  featured: boolean;
  orden?: number;
  esOferta?: boolean;
  ofertaHasta?: string;
  descuento?: number;
  activo?: boolean;
  regalo?: string;
}

/* ─── helpers ─── */

function fmt(price: number): string {
  return price.toLocaleString("es-AR");
}

function fixDriveImg(url: string): string {
  if (!url) return "";
  if (url.includes("lh3.googleusercontent.com/d/")) {
    const id = url.split("/d/")[1]?.split(/[?#]/)[0];
    if (id) return `https://drive.google.com/thumbnail?id=${id}&sz=w800`;
  }
  return url;
}

/* ─── cart types ─── */

interface CartItem {
  product: Product;
  variant: Variant | null;
  qty: number;
  cartKey: string;
}

function cartKey(product: Product, variant: Variant | null): string {
  return variant ? `${product.id}::${variant.name}` : product.id;
}

function itemPrice(item: CartItem): number {
  const base = item.variant ? item.variant.price : item.product.price;
  const dto = item.product.descuento ?? 0;
  return dto > 0 ? Math.round(base * (1 - dto / 100)) : base;
}

/* ─── ProductCard ─── */

function ProductCard({
  product,
  onAdd,
}: {
  product: Product;
  onAdd: (p: Product, v: Variant | null) => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [showImg, setShowImg] = useState(false);
  const hasVariants = product.variants.length > 0;
  const selected = hasVariants ? product.variants[selectedIdx] : null;

  const variantePausada = selected ? (selected.activo === false) : false;

  const basePrice = selected ? selected.price : product.price;
  const dto = product.descuento ?? 0;
  const displayPrice = dto > 0 ? Math.round(basePrice * (1 - dto / 100)) : basePrice;

  const cardImage = fixDriveImg(selected?.image || product.image);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 shadow-sm transition-transform hover:-translate-y-1">
      {dto > 0 && (
        <div className="absolute top-0 right-0 z-10 overflow-hidden w-24 h-24 pointer-events-none">
          <div className="absolute top-[10px] right-[-30px] w-[140px] rotate-45 bg-red-500 py-1 text-center text-[11px] font-bold text-white shadow-md">
            -{dto}% OFF
          </div>
        </div>
      )}
      {cardImage && (
        <>
          <img
            src={cardImage}
            alt={product.name}
            className="h-40 w-full cursor-pointer object-cover animate-fade-in"
            style={{ animationFillMode: "both" }}
            onClick={() => setShowImg(true)}
          />
          {showImg && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
              onClick={() => setShowImg(false)}
            >
              <div className="relative max-h-[85vh] max-w-lg">
                <img src={cardImage} alt={product.name} className="max-h-[85vh] w-full rounded-2xl object-contain" />
                <p className="mt-3 text-center text-sm font-semibold">{product.name}</p>
              </div>
            </div>
          )}
        </>
      )}
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">{product.name}</h3>
            <p className="whitespace-pre-line text-xs text-white/70">{product.description}</p>
          </div>
          <div className="shrink-0 text-right">
            {dto > 0 && (
              <span className="block text-[10px] text-white/40 line-through">
                ${fmt(basePrice)}
              </span>
            )}
            <span className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ${dto > 0 ? "bg-red-500 text-white" : "bg-brand-cyan/80 text-brand-dark"}`}>
              $ {fmt(displayPrice)}
            </span>
          </div>
        </div>

        {hasVariants && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {product.variants.map((v, i) => (
                <button
                  key={i}
                  onClick={() => setSelectedIdx(i)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    i === selectedIdx
                      ? (v.activo === false ? "bg-red-500/80 text-white" : "bg-brand-cyan text-brand-dark")
                      : (v.activo === false ? "border border-red-500/30 text-red-400/60 line-through" : "border border-white/20 text-white/70 hover:border-white/50")
                  }`}
                >
                  {v.name}
                </button>
              ))}
            </div>

            {selected?.description && (
              <p className="text-xs text-white/60">{selected.description}</p>
            )}
          </>
        )}

        {(selected?.regalo || (!hasVariants && product.regalo)) && (
          <div className="w-full rounded-full bg-green-500/15 px-3 py-1.5 text-center text-xs font-semibold text-green-400">
            🎁 {selected?.regalo || product.regalo}
          </div>
        )}

        {variantePausada ? (
          <div className="w-full rounded-full border border-red-500/30 bg-red-500/5 px-4 py-2 text-center text-sm font-semibold text-red-400">
            No disponible por el momento
          </div>
        ) : (
          <button
            onClick={() => onAdd(product, selected)}
            className="w-full rounded-full border border-white/20 px-4 py-2 text-sm font-semibold text-white/90 transition-colors hover:border-brand-cyan hover:text-brand-cyan"
          >
            + Agregar
          </button>
        )}
      </div>
    </div>
  );
}

/* ─── MenuPage ─── */

export default function MenuPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    getDocs(collection(db, "productos"))
      .then((snap) => {
        const prods: Product[] = snap.docs
          .map((d) => d.data() as Product)
          .filter((p) => p.activo !== false)
          .sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999));
        setProducts(prods);
        if (prods.length === 0) setError("No hay productos cargados. Importá desde el panel de Admin.");
      })
      .catch(() => setError("Error al cargar los productos."))
      .finally(() => setLoadingProducts(false));
  }, []);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [orderType, setOrderType] = useState<"takeaway" | "delivery">("takeaway");
  const [payMethod, setPayMethod] = useState<"efectivo" | "transferencia">("efectivo");
  const [abonaConEfectivo, setAbonaConEfectivo] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [address, setAddress] = useState("");

  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [showEventModal, setShowEventModal] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<{ numero: string; total: number; reserva?: string; hora?: string } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(null), 2000);
  }, []);

  /* Google Places Autocomplete */
  const addressInputRef = useRef<HTMLInputElement>(null);
  const autocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);

  useEffect(() => {
    if (orderType !== "delivery") return;

    const MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
    if (!MAPS_KEY) return;

    function initAutocomplete() {
      if (!addressInputRef.current || autocompleteRef.current) return;
      const ac = new google.maps.places.Autocomplete(addressInputRef.current, {
        componentRestrictions: { country: "ar" },
        types: ["address"],
      });
      ac.addListener("place_changed", () => {
        const place = ac.getPlace();
        if (place.formatted_address) setAddress(place.formatted_address);
      });
      autocompleteRef.current = ac;
    }

    if (typeof google !== "undefined" && google.maps?.places) {
      initAutocomplete();
      return;
    }

    if (!document.querySelector('script[src*="maps.googleapis.com"]')) {
      const script = document.createElement("script");
      script.src = `https://maps.googleapis.com/maps/api/js?key=${MAPS_KEY}&libraries=places`;
      script.async = true;
      script.onload = () => initAutocomplete();
      document.head.appendChild(script);
    }

    return () => {
      autocompleteRef.current = null;
    };
  }, [orderType]);

  /* derived data */
  const ahora = new Date();
  const hoyStr = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, "0")}-${String(ahora.getDate()).padStart(2, "0")}`;
  const ofertas = products.filter((p) => p.esOferta && (!p.ofertaHasta || p.ofertaHasta >= hoyStr));
  const ofertaIds = new Set(ofertas.map((p) => p.id));
  const featuredProducts = products.filter((p) => p.featured && !ofertaIds.has(p.id));
  const menuProducts = products.filter((p) => !p.featured && !ofertaIds.has(p.id));

  const categories = useMemo(() => {
    const set = new Set<string>();
    menuProducts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [menuProducts]);

  const filteredProducts = useMemo(() => {
    let list = menuProducts;
    if (activeCategory)
      list = list.filter((p) => p.category === activeCategory);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      );
    }
    return list;
  }, [menuProducts, search, activeCategory]);

  /* cart logic */
  const addToCart = (product: Product, variant: Variant | null) => {
    const key = cartKey(product, variant);
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.cartKey === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { product, variant, qty: 1, cartKey: key }];
    });
    const label = variant
      ? `${product.name} (${variant.name})`
      : product.name;
    showToast(`${label} agregado al carrito`);
  };

  const removeFromCart = (key: string) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.cartKey === key);
      if (idx < 0) return prev;
      if (prev[idx].qty <= 1) return prev.filter((_, i) => i !== idx);
      const next = [...prev];
      next[idx] = { ...next[idx], qty: next[idx].qty - 1 };
      return next;
    });
  };

  const addOneMore = (key: string) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.cartKey === key);
      if (idx < 0) return prev;
      const next = [...prev];
      next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
      return next;
    });
  };

  const totalItems = cart.reduce((s, i) => s + i.qty, 0);
  const totalPrice = cart.reduce((s, i) => s + i.qty * itemPrice(i), 0);

  /* ─── Reservas ─── */
  const [reservaFecha, setReservaFecha] = useState<string>("");
  const [reservaHora, setReservaHora] = useState<string>("");

  const [diasOperativos, setDiasOperativos] = useState<number[]>([0, 4, 5, 6]);
  const [excepcionesRemoto, setExcepcionesRemoto] = useState<string[]>([]);

  useEffect(() => {
    getDoc(doc(db, "config", "horarios")).then((snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (data.diasOperativos) setDiasOperativos(data.diasOperativos);
        if (data.excepciones) setExcepcionesRemoto(data.excepciones);
      }
    }).catch(() => {});
  }, []);

  const hoy = new Date();
  const diaHoy = hoy.getDay();
  const hoyISO = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;

  const pedidoInmediatoExcepcional = excepcionesRemoto.includes(hoyISO);
  const horaActual = hoy.getHours();
  const esDiaOperativo = diasOperativos.includes(diaHoy) || pedidoInmediatoExcepcional;
  const antesDeApertura = esDiaOperativo && horaActual < 19;
  /** Antes de las 19, delivery se maneja como pedido normal; takeaway exige elegir horario de retiro. */
  const localAbierto =
    esDiaOperativo && (!antesDeApertura || orderType === "delivery");

  const proximosDiasOperativos = useMemo(() => {
    const dias: { label: string; value: string }[] = [];
    const d = new Date();
    if (antesDeApertura && orderType === "takeaway") {
      dias.push({ label: "Hoy", value: hoyISO });
    }
    for (let i = 1; i <= 14 && dias.length < 6; i++) {
      const next = new Date(d);
      next.setDate(d.getDate() + i);
      if (diasOperativos.includes(next.getDay()) || excepcionesRemoto.includes(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`)) {
        const dayName = next.toLocaleDateString("es-AR", { weekday: "long" });
        const dateStr = next.toLocaleDateString("es-AR", { day: "numeric", month: "numeric" });
        const iso = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
        dias.push({
          label: `${dayName.charAt(0).toUpperCase() + dayName.slice(1)} ${dateStr}`,
          value: iso,
        });
      }
    }
    return dias;
  }, [diasOperativos, antesDeApertura, hoyISO, excepcionesRemoto, orderType]);

  const horariosReserva = useMemo(() => {
    const slots: string[] = ["19:30"];
    for (let h = 20; h <= 21; h++) {
      slots.push(`${h}:00`);
      slots.push(`${h}:30`);
    }
    slots.push("22:00");
    slots.push("22:30");
    return slots;
  }, []);

  const esReservaFutura = reservaFecha !== "" && reservaFecha !== hoyISO;
  const esReserva = !localAbierto || reservaFecha !== "";

  useEffect(() => {
    if (esReservaFutura) setPayMethod("transferencia");
  }, [esReservaFutura]);

  useEffect(() => {
    if (antesDeApertura && orderType === "delivery") {
      setReservaFecha("");
      setReservaHora("");
    }
  }, [antesDeApertura, orderType]);

  const phoneValid = phone.length >= 8 && phone.length <= 15;
  const nameAndPhoneOk = name.trim().length > 0 && phoneValid;
  const canConfirm = nameAndPhoneOk && totalItems > 0 && (!esReserva || (reservaFecha !== "" && reservaHora !== ""));

  const buildShippingMsg = () => {
    const items = cart
      .map((i) => {
        const label = i.variant
          ? `${i.product.name} (${i.variant.name})`
          : i.product.name;
        return `• ${label} x${i.qty} — $${fmt(i.qty * itemPrice(i))}`;
      })
      .join("\n");

    return [
      `Hola! Quiero hacer un pedido a esta dirección:`,
      `📍 ${address}`,
      ``,
      `¿Cuánto sale el envío?`,
      ``,
      ...(cart.length > 0
        ? [`Mi pedido:`, items, ``, `*Total: $${fmt(totalPrice)}*`]
        : []),
      name ? `Nombre: ${name}` : null,
      phone ? `Teléfono: ${phone}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  };

  const handleConfirm = () => {
    const numeroPedido = `NTE-${Math.floor(1000 + Math.random() * 9000)}`;
    const orderTotal = totalPrice;

    const itemsList = cart.map((i) => {
      const regalo = i.variant?.regalo || (!i.variant && i.product.regalo) || "";
      return {
        nombre: i.variant
          ? `${i.product.name} (${i.variant.name})`
          : i.product.name,
        cantidad: i.qty,
        precioUnitario: itemPrice(i),
        subtotal: i.qty * itemPrice(i),
        ...(regalo ? { regalo } : {}),
      };
    });

    addDoc(collection(db, "pedidos"), {
      numeroPedido,
      items: itemsList,
      total: orderTotal,
      estado: esReservaFutura ? "reserva" : "pendiente",
      tipo: orderType === "takeaway" ? "Take Away" : "Delivery",
      pago: payMethod === "efectivo" ? "Efectivo" : "Transferencia",
      ...(payMethod === "efectivo" && abonaConEfectivo ? { abonaCon: parseInt(abonaConEfectivo) } : {}),
      cliente: { nombre: name, telefono: phone },
      ...(orderType === "delivery" && address ? { direccion: address } : {}),
      ...(notes ? { notas: notes } : {}),
      ...(esReserva && reservaFecha ? { fechaReserva: reservaFecha } : {}),
      ...(esReserva && reservaHora ? { horaReserva: reservaHora } : {}),
      esReserva: esReservaFutura,
      timestamp: serverTimestamp(),
    }).catch((e) => console.error("Error guardando pedido:", e));

    setCartOpen(false);
    setConfirmedOrder({ numero: numeroPedido, total: orderTotal, reserva: esReserva ? reservaFecha : undefined, hora: esReserva ? reservaHora : undefined });
    setCart([]);
    setName("");
    setPhone("");
    setAddress("");
    setNotes("");
    setAbonaConEfectivo("");
    setReservaFecha("");
    setReservaHora("");
  };

  /* toggle buttons helper */
  const pill = (active: boolean) =>
    active
      ? "bg-brand-cyan text-brand-dark"
      : "border border-white/20 text-white/80 hover:border-white/60";

  return (
    <div className="min-h-screen">
      {/* ── Toast ── */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 animate-fade-in rounded-full bg-brand-cyan px-5 py-2.5 text-sm font-semibold text-brand-dark shadow-lg">
          {toast}
        </div>
      )}

      {/* ── Header / Cart ── */}
      <header className="fixed right-4 top-4 z-30">
        <div className="relative">
          <div>
            <button
              onClick={() => setCartOpen((o) => !o)}
              className="relative flex cursor-pointer items-center gap-2 rounded-full border border-white/20 bg-brand-dark/70 px-3 py-2 text-sm transition-colors hover:border-white/60"
              aria-label="Carrito"
            >
              <img
                src="/logonoteenrolles.jpeg"
                alt="No Te Enrolles"
                className="h-6 w-6 rounded-full object-cover"
              />
              <span className="text-xs text-white/80">Ver tu pedido</span>
              <span className="absolute -right-2 -top-2 grid h-5 w-5 place-items-center rounded-full bg-brand-cyan text-[10px] font-semibold text-brand-dark">
                {totalItems}
              </span>
            </button>

            {cartOpen && (
            <div className="absolute right-0 mt-3 w-[90vw] max-w-sm rounded-3xl border border-white/10 bg-brand-dark/95 p-4 shadow-2xl backdrop-blur">
              <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Detalle del pedido</h3>
                  <span className="text-xs text-white/60">
                    Items: {totalItems}
                  </span>
                </div>

                <div className="space-y-3">
                  {cart.length === 0 ? (
                    <p className="text-xs text-white/60">
                      Todavia no agregaste productos.
                    </p>
                  ) : (
                    cart.map((item) => (
                      <div
                        key={item.cartKey}
                        className="flex items-center justify-between gap-2"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold truncate">
                            {item.product.name}
                          </p>
                          {item.variant && (
                            <p className="text-[11px] text-white/50 truncate">
                              {item.variant.name}
                            </p>
                          )}
                          {(item.variant?.regalo || (!item.variant && item.product.regalo)) && (
                            <p className="text-[10px] font-semibold text-green-400">
                              🎁 {item.variant?.regalo || item.product.regalo}
                            </p>
                          )}
                          <p className="text-xs text-white/60">
                            ${fmt(itemPrice(item))} c/u
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => removeFromCart(item.cartKey)}
                            className="grid h-6 w-6 place-items-center rounded-full border border-white/20 text-xs hover:border-white/60"
                          >
                            −
                          </button>
                          <span className="text-sm font-semibold">
                            {item.qty}
                          </span>
                          <button
                            onClick={() => addOneMore(item.cartKey)}
                            className="grid h-6 w-6 place-items-center rounded-full border border-white/20 text-xs hover:border-white/60"
                          >
                            +
                          </button>
                        </div>
                        <span className="text-sm font-bold text-brand-cyan">
                          ${fmt(item.qty * itemPrice(item))}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-white/10 pt-3">
                  <span className="text-xs text-white/60">Total</span>
                  <span className="text-base font-bold text-brand-cyan">
                    $ {fmt(totalPrice)}
                  </span>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-[0.2em] text-white/60">
                    Finalizar pedido
                  </h4>

                  {pedidoInmediatoExcepcional && !diasOperativos.includes(diaHoy) && (
                    <div className="rounded-2xl border border-green-500/40 bg-green-500/10 px-3 py-2">
                      <p className="text-xs font-semibold text-green-400">
                        Hoy tomamos pedidos por la web (día excepcional)
                      </p>
                      <p className="text-[10px] text-green-300/80">
                        Podés confirmar tu pedido como cualquier día de apertura.
                      </p>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setOrderType("takeaway")}
                      className={`flex-1 rounded-full px-3 py-2 text-xs font-semibold transition-colors ${pill(orderType === "takeaway")}`}
                    >
                      Take Away
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrderType("delivery")}
                      className={`flex-1 rounded-full px-3 py-2 text-xs font-semibold transition-colors ${pill(orderType === "delivery")}`}
                    >
                      Delivery
                    </button>
                  </div>

                  {antesDeApertura && orderType === "delivery" && (
                    <div className="rounded-2xl border border-orange-500/30 bg-orange-500/10 px-3 py-2">
                      <p className="text-xs font-semibold text-orange-300">
                        Los envíos se realizan a partir de las 19:30hs
                      </p>
                      <p className="text-[10px] text-orange-200/70">
                        Podés confirmar tu pedido ahora; el reparto sale desde ese horario.
                      </p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <p className="text-[10px] uppercase tracking-[0.2em] text-white/60">
                      Medio de pago
                    </p>
                    {esReservaFutura ? (
                      <div className="rounded-full bg-purple-500/20 px-3 py-2 text-center text-xs font-semibold text-purple-400">
                        Transferencia (único medio para reservas)
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setPayMethod("efectivo")}
                          className={`flex-1 rounded-full px-3 py-2 text-xs font-semibold transition-colors ${pill(payMethod === "efectivo")}`}
                        >
                          Efectivo
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayMethod("transferencia")}
                          className={`flex-1 rounded-full px-3 py-2 text-xs font-semibold transition-colors ${pill(payMethod === "transferencia")}`}
                        >
                          Transferencia
                        </button>
                      </div>
                    )}
                  </div>

                  {payMethod === "efectivo" && (
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="off"
                      className="w-full rounded-2xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none"
                      placeholder="¿Con cuánto abonás? (ej: 20000)"
                      value={abonaConEfectivo}
                      onChange={(e) => setAbonaConEfectivo(e.target.value.replace(/\D/g, ""))}
                    />
                  )}

                  {payMethod === "transferencia" && (
                    <div className="rounded-2xl border border-white/15 bg-white/5 px-3 py-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-[10px] uppercase tracking-widest text-white/50">CVU</p>
                          <p className="text-xs font-semibold text-white">0000003100072291235861</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText("0000003100072291235861");
                            showToast("CVU copiado");
                          }}
                          className="rounded-full border border-white/20 px-2.5 py-1 text-[10px] font-semibold text-white/70 hover:border-white/50"
                        >
                          Copiar
                        </button>
                      </div>
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-[10px] uppercase tracking-widest text-white/50">Alias</p>
                          <p className="text-xs font-semibold text-white">noteenrolles.mp</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText("noteenrolles.mp");
                            showToast("Alias copiado");
                          }}
                          className="rounded-full border border-white/20 px-2.5 py-1 text-[10px] font-semibold text-white/70 hover:border-white/50"
                        >
                          Copiar
                        </button>
                      </div>
                      <p className="text-[10px] text-white/50">
                        El pedido se confirma una vez recibido el comprobante de transferencia por WhatsApp.
                      </p>
                    </div>
                  )}

                  <input
                    className="w-full rounded-2xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none"
                    placeholder="Nombre y apellido"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />

                  <div className="space-y-1">
                    <input
                      className="w-full rounded-2xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none"
                      placeholder="Telefono (8-15 digitos)"
                      type="tel"
                      value={phone}
                      onChange={(e) =>
                        setPhone(e.target.value.replace(/\D/g, ""))
                      }
                    />
                  </div>

                  {orderType === "delivery" ? (
                    <div className="space-y-2">
                      <input
                        ref={addressInputRef}
                        className="w-full rounded-2xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none"
                        placeholder="Dirección de entrega"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                      />
                      {address.trim().length > 3 &&
                        !address.toLowerCase().includes("boulogne") &&
                        (nameAndPhoneOk ? (
                          <a
                            href={`https://wa.me/5491161975621?text=${encodeURIComponent(
                              buildShippingMsg()
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block w-full rounded-full border border-brand-cyan px-3 py-2 text-center text-xs font-semibold text-brand-cyan transition-colors hover:bg-brand-cyan hover:text-brand-dark"
                          >
                            Consultar envío
                          </a>
                        ) : (
                          <p className="text-center text-[10px] text-white/50">
                            Completá nombre y teléfono para consultar envío
                          </p>
                        ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white/80">
                      <p className="font-semibold text-white">
                        Retira tu pedido en
                      </p>
                      <p className="text-[11px] text-white/70">
                        Fray Mamerto Esquiu 2735 - Boulogne
                      </p>
                    </div>
                  )}

                  {/* Selector de reserva */}
                  <div className="space-y-2">
                    {!localAbierto && (
                      <div className="rounded-2xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2">
                        <p className="text-xs font-semibold text-yellow-400">
                          {antesDeApertura
                            ? "Abrimos a las 19hs — Elegí tu horario de retiro"
                            : `El local abre ${[...diasOperativos].sort((a, b) => ((a || 7) - (b || 7))).map((d) => ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"][d]).join(", ")}`}
                        </p>
                        <p className="text-[10px] text-yellow-300/70">
                          {antesDeApertura ? "Tu pedido se prepara a partir de las 19:30hs" : "Elegí un día para reservar tu pedido"}
                        </p>
                      </div>
                    )}
                    {localAbierto && (
                      <button
                        type="button"
                        onClick={() => { setReservaFecha(reservaFecha ? "" : proximosDiasOperativos[0]?.value ?? ""); setReservaHora(""); }}
                        className={`w-full rounded-full px-3 py-2 text-xs font-semibold transition-colors ${
                          reservaFecha
                            ? "bg-purple-500/20 text-purple-400 border border-purple-500/40"
                            : "border border-white/20 text-white/60 hover:border-white/40"
                        }`}
                      >
                        {reservaFecha ? "Cancelar reserva" : "Reservar para otro día"}
                      </button>
                    )}
                    {(esReserva || reservaFecha) && (
                      <>
                        <div className="flex flex-wrap gap-1.5">
                          {proximosDiasOperativos.map((dia) => (
                            <button
                              key={dia.value}
                              type="button"
                              onClick={() => setReservaFecha(dia.value)}
                              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                                reservaFecha === dia.value
                                  ? "bg-purple-500 text-white"
                                  : "border border-white/20 text-white/60 hover:border-purple-400 hover:text-purple-400"
                              }`}
                            >
                              {dia.label}
                            </button>
                          ))}
                        </div>
                        {reservaFecha && (
                          <div>
                            <p className="mb-1.5 text-[10px] uppercase tracking-[0.2em] text-white/60">
                              {orderType === "delivery" ? "Horario de retiro/entrega" : "Horario de retiro"}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {horariosReserva.map((h) => (
                                <button
                                  key={h}
                                  type="button"
                                  onClick={() => setReservaHora(h)}
                                  className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                                    reservaHora === h
                                      ? "bg-purple-500 text-white"
                                      : "border border-white/20 text-white/60 hover:border-purple-400 hover:text-purple-400"
                                  }`}
                                >
                                  {h}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  <textarea
                    className="min-h-[70px] w-full resize-none rounded-2xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none"
                    placeholder="Notas (opcional)"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />

                  <button
                    disabled={!canConfirm}
                    onClick={handleConfirm}
                    className={`w-full rounded-full px-4 py-2 text-sm font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50 ${
                      esReservaFutura
                        ? "bg-purple-500 text-white"
                        : "bg-brand-cyan text-brand-dark"
                    }`}
                  >
                    {esReservaFutura ? "Reservar pedido" : "Confirmar pedido"}
                  </button>
                  {!nameAndPhoneOk && totalItems > 0 && (
                    <p className="text-center text-[10px] text-white/50">
                      Completá nombre y teléfono para confirmar
                    </p>
                  )}
                  {esReserva && totalItems > 0 && nameAndPhoneOk && (!reservaFecha || !reservaHora) && (
                    <p className="text-center text-[10px] text-white/50">
                      {!reservaFecha ? "Seleccioná un día para reservar" : "Seleccioná un horario para la reserva"}
                    </p>
                  )}
                </div>
              </div>
            </div>
            )}
          </div>
        </div>
      </header>

      {/* ── Hero ── */}
      <section className="bg-brand-gradient">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-14 text-brand-dark md:py-20">
          <div className="grid gap-6 md:grid-cols-[320px_1fr] md:items-center md:gap-10">
            <div className="flex justify-center md:justify-start">
              <img
                src="/logonoteenrolles.jpeg"
                alt="No Te Enrolles"
                className="h-44 w-44 rounded-3xl object-cover shadow-lg md:h-64 md:w-64"
              />
            </div>
            <div className="flex flex-col gap-4">
              <h1 className="font-logo text-4xl leading-tight md:text-6xl">
                El Sushi que no te enrolla
              </h1>
              <p className="text-sm text-brand-dark/80 md:text-lg">
                Pedidos rapidos, rolls creativos y niguiris frescos para que
                disfrutes sin vueltas.
              </p>
              <div className="flex items-center gap-3">
                <a
                  href="#menu"
                  className="rounded-full border border-brand-dark/40 px-5 py-3 text-sm font-semibold text-brand-dark/90 transition-colors hover:bg-white/40"
                >
                  Ver Menu
                </a>
                <button
                  onClick={() => setShowEventModal(true)}
                  className="rounded-full bg-brand-dark px-5 py-3 text-sm font-semibold text-white shadow-lg transition-transform hover:-translate-y-0.5"
                >
                  Info para evento
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Main ── */}
      <main className="mx-auto w-full max-w-6xl px-4 py-10">
        {loadingProducts && (
          <p className="mb-8 text-center text-sm text-white/50">Cargando menú...</p>
        )}
        {error && (
          <div className="mb-8 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {/* ─ Ofertas del día ─ */}
        {ofertas.length > 0 && (
          <section className="mb-10">
            <div className="flex items-center gap-3">
              <div className="rounded-full bg-red-500 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white animate-pulse">
                Oferta
              </div>
              <h2 className="text-2xl font-bold">Oferta del día</h2>
            </div>

            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {ofertas.map((p) => (
                <ProductCard key={p.id} product={p} onAdd={addToCart} />
              ))}
            </div>
          </section>
        )}

        {/* ─ Novedades ─ */}
        {featuredProducts.length > 0 && (
          <section className="mb-10">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-white/60">
                  Novedades
                </p>
                <h2 className="text-2xl font-bold">Lo nuevo del menu</h2>
              </div>
            </div>

            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {featuredProducts.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  onAdd={addToCart}
                />
              ))}
            </div>
          </section>
        )}

        {/* ─ Clásicos – filtros ─ */}
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-white/60">
              Elegi tu favorito
            </p>
            <h2 className="text-2xl font-bold">Nuestros clasicos</h2>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative">
              <input
                className="w-full rounded-full border border-white/20 bg-white/5 px-4 py-2 text-sm text-white placeholder:text-white/50 focus:border-brand-cyan focus:outline-none sm:w-60"
                placeholder="Buscar sushi..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() =>
                    setActiveCategory((prev) =>
                      prev === cat ? null : cat
                    )
                  }
                  className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                    activeCategory === cat
                      ? "bg-brand-cyan text-brand-dark"
                      : "border border-white/20 text-white/80 hover:border-white/60 hover:text-white"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ─ Grid de productos ─ */}
        <section
          id="menu"
          className="mt-8 grid gap-6 scroll-mt-24 sm:grid-cols-2 lg:grid-cols-3"
        >
          {filteredProducts.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              onAdd={addToCart}
            />
          ))}
          {filteredProducts.length === 0 && (
            <p className="col-span-full text-center text-sm text-white/50">
              No se encontraron productos.
            </p>
          )}
        </section>
      </main>

      {/* ── Modal Eventos ── */}
      {/* ── Modal Pedido Confirmado ── */}
      {confirmedOrder && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setConfirmedOrder(null)}
        >
          <div
            className="relative w-full max-w-sm rounded-3xl border border-white/10 bg-brand-dark p-6 shadow-2xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full ${confirmedOrder.reserva ? "bg-purple-500/20" : "bg-green-500/20"}`}>
              <span className="text-3xl">{confirmedOrder.reserva ? "📅" : "✓"}</span>
            </div>

            <h2 className="text-xl font-bold">
              {confirmedOrder.reserva ? "Reserva confirmada" : "Pedido confirmado"}
            </h2>

            <p className="mt-2 text-sm text-white/60">Tu número de pedido es</p>
            <p className="mt-1 text-2xl font-bold text-brand-cyan">
              {confirmedOrder.numero}
            </p>
            {confirmedOrder.reserva && (
              <p className="mt-2 rounded-full bg-purple-500/20 px-3 py-1 text-xs font-semibold text-purple-400 inline-block">
                Reservado para {new Date(confirmedOrder.reserva + "T12:00:00").toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}
                {confirmedOrder.hora && ` a las ${confirmedOrder.hora}hs`}
              </p>
            )}
            <p className="mt-2 text-sm text-white/50">
              Total: <span className="font-semibold text-white">${fmt(confirmedOrder.total)}</span>
            </p>

            <div className="mt-6 space-y-3">
              <a
                href={`/estado.html?pedido=${confirmedOrder.numero}`}
                className="block w-full rounded-full bg-brand-cyan px-4 py-3 text-sm font-semibold text-brand-dark text-center transition-transform hover:-translate-y-0.5"
              >
                Ver estado del pedido en vivo
              </a>
              <a
                href={`https://wa.me/5491161975621?text=${encodeURIComponent(
                  `Hola! Quiero consultar sobre mi pedido ${confirmedOrder.numero}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full rounded-full border border-white/20 px-4 py-3 text-sm font-semibold text-white/70 text-center transition-colors hover:border-white/50"
              >
                Contactar por WhatsApp
              </a>
              <button
                onClick={() => setConfirmedOrder(null)}
                className="w-full rounded-full border border-white/10 px-4 py-3 text-sm text-white/40 transition-colors hover:border-white/30"
              >
                Volver al menú
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal Eventos ── */}
      {showEventModal && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowEventModal(false)}
        >
          <div
            className="relative w-full max-w-2xl rounded-3xl border border-white/10 bg-brand-dark p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 className="text-xl font-bold">Eventos No Te Enrolles</h2>
              <button
                onClick={() => setShowEventModal(false)}
                className="shrink-0 rounded-full border border-white/20 px-4 py-1.5 text-sm font-semibold text-white/80 transition-colors hover:border-white/60"
              >
                Cerrar
              </button>
            </div>

            <p className="mt-3 text-sm text-white/70">
              Armamos combos personalizados para eventos, reuniones y
              celebraciones. Contanos la cantidad de personas y el tipo de
              evento para cotizarte una propuesta a medida.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-4">
              <img
                src="/barco1.jpeg"
                alt="Barco de sushi 1"
                className="h-48 w-full rounded-2xl object-cover"
              />
              <img
                src="/barco2.jpeg"
                alt="Barco de sushi 2"
                className="h-48 w-full rounded-2xl object-cover"
              />
            </div>

            <div className="mt-5 flex justify-end">
              <a
                href="https://wa.me/5491161975621?text=Hola%21%20Quiero%20cotizar%20un%20evento%20con%20No%20Te%20Enrolles"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full bg-brand-cyan px-6 py-3 text-sm font-semibold text-brand-dark shadow-lg transition-transform hover:-translate-y-0.5"
              >
                Cotiza tu evento
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
