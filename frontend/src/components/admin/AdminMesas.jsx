import { useState, useEffect, useCallback } from "react";
import { Loader2 } from "lucide-react";
import { obtenerTodasLasMesas, fijarCantidadMesas } from "../../API/ordenesApi";
import { mensajeDe } from "../../utils/formato";

function AdminMesas() {
  const [mesas, setMesas] = useState([]);
  const [cantidad, setCantidad] = useState("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargar = useCallback(async () => {
    try {
      const lista = await obtenerTodasLasMesas();
      setMesas(lista);
      setCantidad(String(lista.filter((m) => m.activa).length));
      setError("");
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    const primeraCarga = setTimeout(cargar, 0);
    return () => clearTimeout(primeraCarga);
  }, [cargar]);

  const activas = mesas.filter((m) => m.activa).length;
  const nueva = Number(cantidad);
  const cantidadValida = Number.isInteger(nueva) && nueva >= 1 && nueva <= 99;

  const guardar = async (evento) => {
    evento.preventDefault();
    if (guardando || !cantidadValida || nueva === activas) return;

    setGuardando(true);
    setError("");
    setAviso("");
    try {
      const lista = await fijarCantidadMesas(nueva);
      setMesas(lista);
      setCantidad(String(lista.filter((m) => m.activa).length));
      setAviso(`Listo: ahora el restaurante tiene ${nueva} ${nueva === 1 ? "mesa" : "mesas"}.`);
    } catch (err) {
      setError(mensajeDe(err));
    } finally {
      setGuardando(false);
    }
  };

  if (cargando) {
    return (
      <div className="flex justify-center py-20 text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={guardar}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-5"
      >
        <label className="block text-sm font-medium text-slate-700">
          Cantidad de mesas (o fichas)
          <input
            type="number"
            min="1"
            max="99"
            step="1"
            value={cantidad}
            onChange={(e) => {
              setCantidad(e.target.value);
              setAviso("");
            }}
            className="mt-1 block w-40 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
          />
        </label>
        <button
          type="submit"
          disabled={guardando || !cantidadValida || nueva === activas}
          className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
          Guardar
        </button>
        <p className="basis-full text-xs text-slate-500">
          Las mesas se numeran de la 1 a la N. Al bajar la cantidad se desactivan las últimas; no se
          puede quitar una mesa que tenga un pedido abierto.
          {cantidadValida && nueva < activas && (
            <span className="font-semibold text-amber-700">
              {" "}
              Se desactivarán las mesas {nueva + 1} a {activas}.
            </span>
          )}
        </p>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {aviso && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {aviso}
        </div>
      )}

      <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
        {mesas.map((m) => (
          <div
            key={m.numero}
            className={`flex flex-col items-center rounded-xl border-2 p-3 text-center ${
              m.activa
                ? "border-slate-200 bg-white"
                : "border-dashed border-slate-200 bg-slate-50 text-slate-300"
            }`}
          >
            <span className="text-2xl font-black">{m.numero}</span>
            <span className="text-xs">
              {!m.activa ? "Desactivada" : m.ocupada ? "Ocupada" : "Libre"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default AdminMesas;
