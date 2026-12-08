import { useState, useEffect, useCallback } from "react";
import { Loader2, Plus, Pencil, Trash2, LockOpen } from "lucide-react";
import {
  listarUsuarios,
  crearUsuario,
  actualizarUsuario,
  eliminarUsuario,
  desbloquearUsuario,
} from "../../API/usuariosApi";
import { obtenerUsuarioSesion } from "../../API/http";
import { mensajeDe } from "../../utils/formato";
import Modal from "./Modal";

const FORMULARIO_VACIO = {
  nombre: "",
  apellido: "",
  correo: "",
  telefono: "",
  password: "",
  rol: "CAJERO",
};

const entrada =
  "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300";

function AdminUsuarios() {
  const [usuarios, setUsuarios] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  // { tipo: "formulario", usuario } (usuario null = nuevo) o { tipo: "borrar", usuario }
  const [ventana, setVentana] = useState(null);
  const [formulario, setFormulario] = useState(FORMULARIO_VACIO);
  const [errorVentana, setErrorVentana] = useState("");
  const [guardando, setGuardando] = useState(false);

  const idPropio = obtenerUsuarioSesion()?.id;

  const cargar = useCallback(async () => {
    try {
      setUsuarios(await listarUsuarios());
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

  const abrirFormulario = (usuario) => {
    setFormulario(
      usuario
        ? {
            nombre: usuario.nombre,
            apellido: usuario.apellido,
            correo: usuario.correo,
            telefono: usuario.telefono || "",
            password: "",
            rol: usuario.rol,
          }
        : FORMULARIO_VACIO,
    );
    setErrorVentana("");
    setVentana({ tipo: "formulario", usuario });
  };

  const cambiarCampo = (campo, valor) =>
    setFormulario((actual) => ({ ...actual, [campo]: valor }));

  const guardar = async (evento) => {
    evento.preventDefault();
    if (guardando) return;

    const datos = {
      nombre: formulario.nombre.trim(),
      apellido: formulario.apellido.trim(),
      correo: formulario.correo.trim(),
      telefono: formulario.telefono.trim(),
      rol: formulario.rol,
    };
    // Al editar, la contraseña solo se envía si se escribió una nueva
    if (formulario.password !== "" || !ventana.usuario) {
      datos.password = formulario.password;
    }

    setGuardando(true);
    setErrorVentana("");
    try {
      if (ventana.usuario) {
        await actualizarUsuario(ventana.usuario.id, datos);
      } else {
        await crearUsuario(datos);
      }
      setVentana(null);
      await cargar();
    } catch (err) {
      setErrorVentana(mensajeDe(err));
    } finally {
      setGuardando(false);
    }
  };

  // Quita el bloqueo por intentos fallidos; no necesita confirmación (no pierde nada)
  const desbloquear = async (usuario) => {
    setError("");
    try {
      await desbloquearUsuario(usuario.id);
      await cargar();
    } catch (err) {
      setError(mensajeDe(err));
    }
  };

  const borrar = async () => {
    if (guardando) return;
    setGuardando(true);
    setErrorVentana("");
    try {
      await eliminarUsuario(ventana.usuario.id);
      setVentana(null);
      await cargar();
    } catch (err) {
      setErrorVentana(mensajeDe(err));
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{usuarios.length} usuarios</p>
        <button
          onClick={() => abrirFormulario(null)}
          className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-700"
        >
          <Plus className="h-4 w-4" />
          Nuevo usuario
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Nombre</th>
              <th className="px-4 py-3">Correo</th>
              <th className="px-4 py-3">Teléfono</th>
              <th className="px-4 py-3">Rol</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {usuarios.map((u) => {
              const esPropio = String(u.id) === String(idPropio);
              return (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-medium">
                    {u.nombre} {u.apellido}
                    {esPropio && (
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">
                        Tú
                      </span>
                    )}
                    {u.bloqueado_segundos > 0 && (
                      <span
                        title="Demasiados intentos fallidos de contraseña"
                        className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700"
                      >
                        Bloqueado · {Math.ceil(u.bloqueado_segundos / 60)} min
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">{u.correo}</td>
                  <td className="px-4 py-3">{u.telefono}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        u.rol === "ADMIN"
                          ? "bg-indigo-100 text-indigo-700"
                          : u.rol === "MESERO"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {u.rol}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      {u.bloqueado_segundos > 0 && (
                        <button
                          onClick={() => desbloquear(u)}
                          title="Desbloquear"
                          className="cursor-pointer rounded-lg p-2 text-amber-600 hover:bg-amber-50 hover:text-amber-800"
                        >
                          <LockOpen className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        onClick={() => abrirFormulario(u)}
                        title="Editar"
                        className="cursor-pointer rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => {
                          setErrorVentana("");
                          setVentana({ tipo: "borrar", usuario: u });
                        }}
                        disabled={esPropio}
                        title={esPropio ? "No puedes eliminar tu propio usuario" : "Eliminar"}
                        className="cursor-pointer rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {ventana?.tipo === "formulario" && (
        <Modal
          titulo={ventana.usuario ? "Editar usuario" : "Nuevo usuario"}
          onCerrar={() => setVentana(null)}
          ocupado={guardando}
        >
          <form onSubmit={guardar} className="space-y-4">
            {errorVentana && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {errorVentana}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-slate-700">
                Nombre
                <input
                  value={formulario.nombre}
                  onChange={(e) => cambiarCampo("nombre", e.target.value)}
                  required
                  className={entrada}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Apellido
                <input
                  value={formulario.apellido}
                  onChange={(e) => cambiarCampo("apellido", e.target.value)}
                  required
                  className={entrada}
                />
              </label>
            </div>

            <label className="block text-sm font-medium text-slate-700">
              Correo
              <input
                type="email"
                value={formulario.correo}
                onChange={(e) => cambiarCampo("correo", e.target.value)}
                required
                className={entrada}
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-slate-700">
                Teléfono
                <input
                  value={formulario.telefono}
                  onChange={(e) => cambiarCampo("telefono", e.target.value)}
                  required
                  className={entrada}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Rol
                <select
                  value={formulario.rol}
                  onChange={(e) => cambiarCampo("rol", e.target.value)}
                  className={`${entrada} bg-white`}
                >
                  <option value="CAJERO">CAJERO</option>
                  <option value="MESERO">MESERO</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </label>
            </div>

            <label className="block text-sm font-medium text-slate-700">
              {ventana.usuario ? "Contraseña nueva (opcional)" : "Contraseña"}
              <input
                type="password"
                value={formulario.password}
                onChange={(e) => cambiarCampo("password", e.target.value)}
                required={!ventana.usuario}
                autoComplete="new-password"
                placeholder={ventana.usuario ? "Déjala vacía para no cambiarla" : ""}
                className={entrada}
              />
              <span className="mt-1 block text-xs font-normal text-slate-500">
                Mínimo 8 caracteres, con mayúscula, minúscula, número y un carácter especial (@$!%*?&).
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVentana(null)}
                disabled={guardando}
                className="cursor-pointer rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando}
                className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-60"
              >
                {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar
              </button>
            </div>
          </form>
        </Modal>
      )}

      {ventana?.tipo === "borrar" && (
        <Modal
          titulo="Eliminar usuario"
          onCerrar={() => setVentana(null)}
          ocupado={guardando}
          ancho="max-w-md"
        >
          <div className="space-y-4 text-sm text-slate-600">
            {errorVentana && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                {errorVentana}
              </div>
            )}
            <p>
              ¿Eliminar a{" "}
              <span className="font-bold text-slate-900">
                {ventana.usuario.nombre} {ventana.usuario.apellido}
              </span>{" "}
              ({ventana.usuario.correo})? Ya no podrá iniciar sesión.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setVentana(null)}
                disabled={guardando}
                className="cursor-pointer rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                onClick={borrar}
                disabled={guardando}
                className="flex cursor-pointer items-center gap-2 rounded-lg bg-red-600 px-5 py-2 font-bold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
                Sí, eliminar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default AdminUsuarios;
