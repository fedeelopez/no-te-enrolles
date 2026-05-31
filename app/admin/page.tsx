"use client";

import { useEffect, useState, useCallback } from "react";
import { db } from "../lib/firebase";
import {
  collection,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  writeBatch,
  getDoc,
  setDoc,
} from "firebase/firestore";

const ADMIN_PASS = "noteenrolles2026";
/** Pasar a true solo si necesitás migrar de nuevo desde el Google Sheet. */
const SHOW_SHEET_IMPORT = false;

interface Variant {
  name: string;
  description: string;
  price: number;
  image?: string;
  activo?: boolean;
  regalo?: string;
}

interface Product {
  id: string;
  firestoreId?: string;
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

const SHEET_ID = "1JWGeRk03XZvUWYhNOY4yf7inO4YYudc9shFyC1mIvUE";
const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv`;

function driveImageUrl(url: string): string {
  if (!url) return "";
  const cleaned = url.replace(/\\_/g, "_");
  const fileMatch = cleaned.match(/\/d\/([^/]+)/);
  if (fileMatch) return `https://drive.google.com/thumbnail?id=${fileMatch[1]}&sz=w800`;
  const ucMatch = cleaned.match(/[?&]id=([^&]+)/);
  if (ucMatch) return `https://drive.google.com/thumbnail?id=${ucMatch[1]}&sz=w800`;
  return cleaned;
}

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let current = "";
  let inQuotes = false;
  let row: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') { current += '"'; i++; }
      else if (char === '"') inQuotes = false;
      else current += char;
    } else {
      if (char === '"') inQuotes = true;
      else if (char === ",") { row.push(current); current = ""; }
      else if (char === "\n" || (char === "\r" && text[i + 1] === "\n")) {
        row.push(current); current = "";
        if (row.some((c) => c.trim())) rows.push(row);
        row = []; if (char === "\r") i++;
      } else if (char === "\r") {
        row.push(current); current = "";
        if (row.some((c) => c.trim())) rows.push(row); row = [];
      } else current += char;
    }
  }
  if (current || row.length) { row.push(current); if (row.some((c) => c.trim())) rows.push(row); }
  return rows;
}

function parseVariantsFromCSV(raw: string): Variant[] {
  if (!raw || !raw.includes("|")) return [];
  return raw.split(";").map((seg) => {
    const p = seg.split("|");
    return {
      name: p[0]?.trim() || "",
      description: p[1]?.trim() || "",
      price: parseInt(p[2]) || 0,
      ...(p[3]?.trim() ? { image: driveImageUrl(p[3].trim()) } : {}),
    };
  }).filter((v) => v.name);
}

function classifyField(value: string): string {
  const v = value.trim();
  if (!v) return "empty";
  if (v.toUpperCase() === "TRUE" || v.toUpperCase() === "FALSE") return "boolean";
  if (v.includes("|")) return "variants";
  if (v.startsWith("http")) return "url";
  return "category";
}

function parseSheetRow(fields: string[]): Omit<Product, "firestoreId"> | null {
  if (fields.length < 4) return null;
  const id = fields[0]?.trim();
  const name = fields[1]?.trim();
  const description = fields[2]?.trim();
  const price = parseInt(fields[3]) || 0;
  if (!id || !name || id === "id") return null;
  let category = "", imageRaw = "", variantsRaw = "", featured = false;
  for (let i = 4; i < fields.length; i++) {
    const val = fields[i]?.trim();
    if (!val) continue;
    const type = classifyField(val);
    if (type === "category") category = val;
    else if (type === "url") imageRaw = val;
    else if (type === "variants") variantsRaw = val;
    else if (type === "boolean") featured = val.toUpperCase() === "TRUE";
  }
  const variants = parseVariantsFromCSV(variantsRaw);
  if (!imageRaw && variants.length > 0) {
    const first = variants.find((v) => v.image);
    if (first) imageRaw = first.image!;
  }
  return { id, name, description, price, category, image: imageRaw.startsWith("http") ? driveImageUrl(imageRaw) : imageRaw, variants, featured };
}

function fmt(n: number) { return n.toLocaleString("es-AR"); }

/* ────────────────────────────────────────── */

export default function AdminPage() {
  const [authed, setAuthed] = useState(false);
  const [pass, setPass] = useState("");
  const [passError, setPassError] = useState(false);
  const [showPass, setShowPass] = useState(false);

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [toast, setToast] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  const DIAS_SEMANA = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const [diasOperativos, setDiasOperativos] = useState<number[]>([0, 4, 5, 6]);
  const [excepciones, setExcepciones] = useState<string[]>([]);
  const [nuevaExcepcion, setNuevaExcepcion] = useState("");
  const [savingHorarios, setSavingHorarios] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [showNewForm, setShowNewForm] = useState(false);

  const [form, setForm] = useState<Omit<Product, "firestoreId">>({
    id: "", name: "", description: "", price: 0, category: "", image: "", variants: [], featured: false, esOferta: false, ofertaHasta: "", descuento: 0, activo: true,
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2500);
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(collection(db, "productos"));
      const prods: Product[] = snap.docs.map((d) => ({
        firestoreId: d.id,
        ...(d.data() as Omit<Product, "firestoreId">),
      }));
      prods.sort((a, b) => (a.orden ?? 999) - (b.orden ?? 999));
      setProducts(prods);
    } catch (e) {
      console.error("Error cargando productos:", e);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (authed) {
      loadProducts();
      getDoc(doc(db, "config", "horarios")).then((snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data.diasOperativos) setDiasOperativos(data.diasOperativos);
          if (data.excepciones) setExcepciones(data.excepciones);
        }
      });
    }
  }, [authed, loadProducts]);

  useEffect(() => {
    if (typeof window !== "undefined" && sessionStorage.getItem("admin_auth") === "1") {
      setAuthed(true);
    }
  }, []);

  const formModalOpen = showNewForm || editingId !== null;

  useEffect(() => {
    if (!formModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEditingId(null);
        setShowNewForm(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [formModalOpen]);

  const handleLogin = () => {
    if (pass === ADMIN_PASS) {
      setAuthed(true);
      sessionStorage.setItem("admin_auth", "1");
      setPassError(false);
    } else {
      setPassError(true);
    }
  };

  const migrateFromSheets = async () => {
    if (!confirm("Esto importará los productos del Google Sheet a Firebase. Los productos existentes NO se borran. ¿Continuar?")) return;
    setMigrating(true);
    try {
      const res = await fetch(CSV_URL);
      if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
      const text = await res.text();
      const rows = parseCSV(text);
      if (rows.length < 2) { showToast("No se encontraron productos en el Sheet"); setMigrating(false); return; }

      const batch = writeBatch(db);
      let count = 0;
      for (let i = 1; i < rows.length; i++) {
        const prod = parseSheetRow(rows[i]);
        if (prod) {
          const ref = doc(collection(db, "productos"));
          batch.set(ref, { ...prod, orden: i });
          count++;
        }
      }
      await batch.commit();
      showToast(`${count} productos importados correctamente`);
      await loadProducts();
    } catch (e) {
      console.error("Error migrando:", e);
      showToast("Error al importar. Revisá la consola.");
    }
    setMigrating(false);
  };

  const startEdit = (prod: Product) => {
    setEditingId(prod.firestoreId || null);
    setForm({ id: prod.id, name: prod.name, description: prod.description, price: prod.price, category: prod.category, image: prod.image, variants: [...prod.variants], featured: prod.featured, orden: prod.orden, esOferta: prod.esOferta ?? false, ofertaHasta: prod.ofertaHasta ?? "", descuento: prod.descuento ?? 0, activo: prod.activo ?? true, regalo: prod.regalo ?? "" });
    setShowNewForm(false);
  };

  const startNew = () => {
    setEditingId(null);
    setShowNewForm(true);
    setForm({ id: "", name: "", description: "", price: 0, category: "", image: "", variants: [], featured: false, esOferta: false, ofertaHasta: "", descuento: 0, activo: true, regalo: "" });
  };

  const cancelEdit = () => { setEditingId(null); setShowNewForm(false); };

  const saveProduct = async () => {
    if (!form.name.trim()) { showToast("El nombre es obligatorio"); return; }
    setSaving(true);
    try {
      const data = {
        id: form.id || form.name.toLowerCase().replace(/\s+/g, "-"),
        name: form.name,
        description: form.description,
        price: form.price,
        category: form.category,
        image: driveImageUrl(form.image),
        variants: form.variants.map((v) => ({ ...v, ...(v.image ? { image: driveImageUrl(v.image) } : {}) })),
        featured: form.featured,
        orden: form.orden ?? products.length,
        esOferta: form.esOferta ?? false,
        ofertaHasta: form.ofertaHasta ?? "",
        descuento: form.descuento ?? 0,
        activo: form.activo ?? true,
        regalo: form.regalo ?? "",
      };

      if (editingId) {
        await updateDoc(doc(db, "productos", editingId), data);
        showToast("Producto actualizado");
      } else {
        await addDoc(collection(db, "productos"), data);
        showToast("Producto creado");
      }
      setEditingId(null);
      setShowNewForm(false);
      await loadProducts();
    } catch (e) {
      console.error("Error guardando:", e);
      showToast("Error al guardar");
    }
    setSaving(false);
  };

  const toggleActivo = async (prod: Product) => {
    if (!prod.firestoreId) return;
    const nuevoEstado = !(prod.activo ?? true);
    try {
      await updateDoc(doc(db, "productos", prod.firestoreId), { activo: nuevoEstado });
      showToast(nuevoEstado ? "Producto activado" : "Producto pausado");
      await loadProducts();
    } catch (e) {
      console.error("Error cambiando estado:", e);
    }
  };

  const deleteProduct = async (fsId: string) => {
    if (!confirm("¿Eliminar este producto?")) return;
    try {
      await deleteDoc(doc(db, "productos", fsId));
      showToast("Producto eliminado");
      await loadProducts();
    } catch (e) {
      console.error("Error eliminando:", e);
    }
  };

  const handleDrop = async (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    const reordered = [...products];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    setProducts(reordered);
    setDragIdx(null);
    setDragOverIdx(null);

    setSavingOrder(true);
    try {
      const batch = writeBatch(db);
      reordered.forEach((p, i) => {
        if (p.firestoreId) {
          batch.update(doc(db, "productos", p.firestoreId), { orden: i });
        }
      });
      await batch.commit();
      showToast("Orden guardado");
    } catch (e) {
      console.error("Error guardando orden:", e);
    }
    setSavingOrder(false);
  };

  const guardarHorarios = async () => {
    setSavingHorarios(true);
    try {
      await setDoc(doc(db, "config", "horarios"), { diasOperativos, excepciones });
      showToast("Horarios guardados");
    } catch (e) {
      console.error("Error guardando horarios:", e);
    }
    setSavingHorarios(false);
  };

  const addVariant = () => setForm((f) => ({ ...f, variants: [...f.variants, { name: "", description: "", price: 0 }] }));
  const removeVariant = (idx: number) => setForm((f) => ({ ...f, variants: f.variants.filter((_, i) => i !== idx) }));
  const updateVariant = (idx: number, key: keyof Variant, val: string | number | boolean) =>
    setForm((f) => ({ ...f, variants: f.variants.map((v, i) => i === idx ? { ...v, [key]: val } : v) }));

  /* ── Login ── */
  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-brand-dark p-4">
        <div className="w-full max-w-xs space-y-4 rounded-2xl border border-white/10 bg-white/5 p-6">
          <h1 className="text-center text-xl font-bold">Admin</h1>
          <div className="relative">
            <input
              type={showPass ? "text" : "password"}
              placeholder="Contraseña"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLogin()}
              className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 pr-10 text-sm text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPass((s) => !s)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-white/40 hover:text-white/70"
            >
              {showPass ? "Ocultar" : "Ver"}
            </button>
          </div>
          {passError && <p className="text-xs text-red-400">Contraseña incorrecta</p>}
          <button onClick={handleLogin} className="w-full rounded-xl bg-brand-cyan py-2 text-sm font-semibold text-brand-dark">
            Ingresar
          </button>
        </div>
      </div>
    );
  }

  /* ── Product Form (contenido del modal) ── */
  const renderFormInner = () => (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <input placeholder="Nombre" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
          className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none" />
        <input placeholder="Categoría" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}
          className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none" />
        <input placeholder="Precio" type="number" value={form.price || ""} onChange={(e) => setForm({ ...form, price: parseInt(e.target.value) || 0 })}
          className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none" />
        <input placeholder="URL de imagen" value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })}
          className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none" />
      </div>
      <textarea placeholder="Descripción" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
        className="min-h-[60px] w-full resize-none rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none" />
      <label className="flex items-center gap-2 text-xs text-white/70">
        <input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} className="accent-brand-cyan" />
        Producto destacado
      </label>
      <div className="flex items-center gap-4">
        <label className="flex items-center gap-2 text-xs text-white/70">
          <input type="checkbox" checked={form.esOferta ?? false} onChange={(e) => setForm({ ...form, esOferta: e.target.checked })} className="accent-red-500" />
          Oferta del día
        </label>
        {form.esOferta && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-white/50">Hasta:</span>
            <input type="date" value={form.ofertaHasta ?? ""} onChange={(e) => setForm({ ...form, ofertaHasta: e.target.value })}
              className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-white focus:border-red-400 focus:outline-none" />
            <span className="text-[10px] text-white/40">(vacío = sin vencimiento)</span>
          </div>
        )}
      </div>

      {/* Descuento */}
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-white/60">Descuento</p>
        <div className="flex gap-2">
          {[0, 5, 10, 15, 20].map((d) => (
            <button key={d} type="button" onClick={() => setForm({ ...form, descuento: d })}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                (form.descuento ?? 0) === d
                  ? d === 0 ? "bg-white/10 text-white" : "bg-red-500 text-white"
                  : "border border-white/20 text-white/50 hover:border-white/40"
              }`}
            >
              {d === 0 ? "Sin dto" : `${d}%`}
            </button>
          ))}
        </div>
      </div>

      {/* Regalo del producto */}
      <input
        placeholder="🎁 Regalo (ej: + 4 piezas de regalo) — dejar vacío si no aplica"
        value={form.regalo ?? ""}
        onChange={(e) => setForm({ ...form, regalo: e.target.value })}
        className="w-full rounded-xl border border-green-500/20 bg-green-500/5 px-3 py-2 text-xs text-green-300 placeholder:text-green-400/30 focus:border-green-400 focus:outline-none"
      />

      <label className="flex items-center gap-2 text-xs text-white/70">
        <input type="checkbox" checked={form.activo ?? true} onChange={(e) => setForm({ ...form, activo: e.target.checked })} className="accent-brand-cyan" />
        Producto visible en el menú
      </label>

      {/* Variantes */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-white/60">Variantes ({form.variants.length})</p>
          <button onClick={addVariant} className="rounded-full border border-white/20 px-2 py-0.5 text-[10px] font-semibold text-white/60 hover:border-brand-cyan hover:text-brand-cyan">
            + Agregar
          </button>
        </div>
        <div className="max-h-[40vh] space-y-2 overflow-y-auto pr-1">
        {form.variants.map((v, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-lg border border-white/10 bg-white/[0.03] p-2 sm:flex-row sm:flex-wrap sm:items-center">
            <input placeholder="Nombre" value={v.name} onChange={(e) => updateVariant(i, "name", e.target.value)}
              className="flex-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[11px] text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none" />
            <input placeholder="Desc" value={v.description} onChange={(e) => updateVariant(i, "description", e.target.value)}
              className="flex-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[11px] text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none" />
            <input placeholder="$" type="number" value={v.price || ""} onChange={(e) => updateVariant(i, "price", parseInt(e.target.value) || 0)}
              className="w-20 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[11px] text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none" />
            <input placeholder="URL img" value={v.image || ""} onChange={(e) => updateVariant(i, "image", e.target.value)}
              className="flex-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[11px] text-white placeholder:text-white/40 focus:border-brand-cyan focus:outline-none" />
            <input placeholder="🎁 Regalo" value={v.regalo || ""} onChange={(e) => updateVariant(i, "regalo", e.target.value)}
              className="w-28 rounded-lg border border-green-500/20 bg-green-500/5 px-2 py-1.5 text-[10px] text-green-300 placeholder:text-green-400/30 focus:border-green-400 focus:outline-none" />
            <button onClick={() => updateVariant(i, "activo", !(v.activo ?? true))}
              className={`shrink-0 rounded-lg px-2 py-1.5 text-[10px] font-bold ${(v.activo ?? true) ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"}`}>
              {(v.activo ?? true) ? "Activa" : "Pausada"}
            </button>
            <button onClick={() => removeVariant(i)} className="text-red-400 hover:text-red-300 text-xs font-bold">✕</button>
          </div>
        ))}
        </div>
      </div>
    </div>
  );

  /* ── Main ── */
  return (
    <div className="min-h-screen bg-brand-dark p-4 md:p-6">
      {toast && (
        <div className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-brand-cyan px-5 py-2.5 text-sm font-semibold text-brand-dark shadow-lg">
          {toast}
        </div>
      )}

      {/* ─── Gestión de Horarios ─── */}
      <div className="mb-8 rounded-2xl border border-white/10 bg-white/5 p-5 space-y-4">
        <h2 className="text-lg font-bold">Horarios de apertura</h2>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-white/50">Días operativos</p>
          <div className="flex flex-wrap gap-2">
            {DIAS_SEMANA.map((nombre, i) => (
              <button key={i} onClick={() => setDiasOperativos((prev) => prev.includes(i) ? prev.filter((d) => d !== i) : [...prev, i].sort())}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${diasOperativos.includes(i) ? "bg-brand-cyan text-brand-dark" : "border border-white/20 text-white/40"}`}>
                {nombre}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-white/50">Días excepcionales (abierto aunque no sea día operativo)</p>
          <div className="flex flex-wrap gap-2">
            {excepciones.map((fecha) => (
              <span key={fecha} className="flex items-center gap-1 rounded-full bg-green-500/20 px-3 py-1 text-xs font-semibold text-green-400">
                {new Date(fecha + "T12:00:00").toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" })}
                <button onClick={() => setExcepciones((prev) => prev.filter((f) => f !== fecha))} className="ml-1 text-green-300 hover:text-white">✕</button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input type="date" value={nuevaExcepcion} onChange={(e) => setNuevaExcepcion(e.target.value)}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white focus:border-brand-cyan focus:outline-none" />
            <button onClick={() => { if (nuevaExcepcion && !excepciones.includes(nuevaExcepcion)) { setExcepciones((prev) => [...prev, nuevaExcepcion].sort()); setNuevaExcepcion(""); } }}
              className="rounded-full border border-green-500/30 px-3 py-1.5 text-xs font-semibold text-green-400 hover:bg-green-500/10">
              + Agregar
            </button>
          </div>
        </div>

        <button onClick={guardarHorarios} disabled={savingHorarios}
          className="rounded-xl bg-brand-cyan px-5 py-2 text-sm font-semibold text-brand-dark disabled:opacity-50">
          {savingHorarios ? "Guardando..." : "Guardar horarios"}
        </button>
      </div>

      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Admin - Productos</h1>
          <p className="text-sm text-white/60">{products.length} producto{products.length !== 1 && "s"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/admin/dashboard.html"
            className="rounded-full border border-purple-500/40 px-3 py-1.5 text-xs font-semibold text-purple-400 hover:bg-purple-500/10">
            Dashboard
          </a>
          {SHOW_SHEET_IMPORT && (
          <button onClick={migrateFromSheets} disabled={migrating}
            className="rounded-full border border-orange-500/40 px-3 py-1.5 text-xs font-semibold text-orange-400 hover:bg-orange-500/10 disabled:opacity-50">
            {migrating ? "Importando..." : "Importar desde Sheet"}
          </button>
          )}
          <button onClick={startNew}
            className="rounded-full bg-brand-cyan px-3 py-1.5 text-xs font-semibold text-brand-dark">
            + Nuevo producto
          </button>
          <button onClick={() => { setAuthed(false); setPass(""); sessionStorage.removeItem("admin_auth"); }}
            className="rounded-full border border-red-500/30 px-3 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/10">
            Salir
          </button>
        </div>
      </header>

      {formModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
          onClick={cancelEdit}
          role="presentation"
        >
          <div
            className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-2xl border border-white/15 bg-brand-dark shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-form-title"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <h3 id="admin-form-title" className="text-base font-bold">
                {editingId ? "Editar producto" : "Nuevo producto"}
              </h3>
              <button
                type="button"
                onClick={cancelEdit}
                className="grid h-9 w-9 place-items-center rounded-full border border-white/20 text-lg text-white/60 hover:border-white/50 hover:text-white"
                aria-label="Cerrar"
              >
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-3">
              {renderFormInner()}
            </div>
            <div className="flex shrink-0 gap-2 border-t border-white/10 bg-brand-dark px-4 py-3">
              <button type="button" onClick={saveProduct} disabled={saving}
                className="flex-1 rounded-xl bg-brand-cyan py-2.5 text-sm font-semibold text-brand-dark disabled:opacity-50">
                {saving ? "Guardando..." : "Guardar"}
              </button>
              <button type="button" onClick={cancelEdit} className="rounded-xl border border-white/20 px-4 py-2.5 text-sm text-white/60 hover:border-white/50">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-center text-sm text-white/50">Cargando productos...</p>
      ) : (
        <>
        {savingOrder && (
          <div className="mb-3 rounded-xl bg-brand-cyan/10 px-4 py-2 text-center text-xs font-semibold text-brand-cyan">
            Guardando orden...
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {products.map((prod, prodIdx) => (
            <div key={prod.firestoreId}>
              <div
                draggable
                onDragStart={() => setDragIdx(prodIdx)}
                onDragOver={(e) => { e.preventDefault(); setDragOverIdx(prodIdx); }}
                onDragLeave={() => setDragOverIdx(null)}
                onDrop={(e) => { e.preventDefault(); if (dragIdx !== null) handleDrop(dragIdx, prodIdx); }}
                onDragEnd={() => { setDragIdx(null); setDragOverIdx(null); }}
                className={`flex flex-col gap-2 rounded-xl border p-3 transition-all ${
                  dragOverIdx === prodIdx ? "border-brand-cyan bg-brand-cyan/10 ring-1 ring-brand-cyan/30" :
                  dragIdx === prodIdx ? "opacity-40 border-white/5" :
                  (prod.activo ?? true) ? "border-white/10 bg-white/5" : "border-white/5 bg-white/[0.02] opacity-50"
                }`}
              >
                <div className="flex gap-2">
                  <div className="cursor-grab active:cursor-grabbing select-none text-base leading-none text-white/25 hover:text-white/50" title="Arrastrar para ordenar">
                    ⠿
                  </div>
                  {prod.image ? (
                    <img src={prod.image} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <div className="h-12 w-12 shrink-0 rounded-lg bg-white/5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1">
                      <p className="text-sm font-semibold leading-tight text-white">{prod.name}</p>
                      {!(prod.activo ?? true) && <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-bold text-white/40">PAUSADO</span>}
                      {prod.esOferta && <span className="rounded-full bg-red-500/20 px-1.5 py-0.5 text-[9px] font-bold text-red-400">OFERTA</span>}
                      {prod.featured && !prod.esOferta && <span className="rounded-full bg-yellow-500/20 px-1.5 py-0.5 text-[9px] font-bold text-yellow-400">DEST</span>}
                      {(prod.descuento ?? 0) > 0 && <span className="rounded-full bg-red-500/20 px-1.5 py-0.5 text-[9px] font-bold text-red-400">-{prod.descuento}%</span>}
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[10px] text-white/45">{prod.category}</p>
                    {prod.variants.length > 0 ? (
                      <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-white/40">
                        {prod.variants.map((v) => {
                          const dto = prod.descuento ?? 0;
                          const final = dto > 0 ? Math.round(v.price * (1 - dto / 100)) : v.price;
                          return dto > 0 ? `${v.name}: ~$${fmt(v.price)}~ $${fmt(final)}` : `${v.name}: $${fmt(v.price)}`;
                        }).join(" · ")}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-xs font-bold text-brand-cyan">
                        {(prod.descuento ?? 0) > 0 ? (
                          <><span className="mr-1 text-[10px] text-white/35 line-through">${fmt(prod.price)}</span>${fmt(Math.round(prod.price * (1 - (prod.descuento ?? 0) / 100)))}</>
                        ) : (
                          <>${fmt(prod.price)}</>
                        )}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 border-t border-white/5 pt-2">
                  <button type="button" onClick={() => startEdit(prod)}
                    className="rounded-full border border-white/20 px-2.5 py-1 text-[10px] font-semibold text-white/70 hover:border-brand-cyan hover:text-brand-cyan">
                    Editar
                  </button>
                  <button type="button" onClick={() => toggleActivo(prod)}
                    className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${(prod.activo ?? true) ? "border-yellow-500/35 text-yellow-400 hover:bg-yellow-500/10" : "border-green-500/35 text-green-400 hover:bg-green-500/10"}`}>
                    {(prod.activo ?? true) ? "Pausar" : "Activar"}
                  </button>
                  <button type="button" onClick={() => deleteProduct(prod.firestoreId!)}
                    className="rounded-full border border-red-500/30 px-2.5 py-1 text-[10px] font-semibold text-red-400 hover:bg-red-500/10">
                    Eliminar
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
        </>
      )}

    </div>
  );
}
