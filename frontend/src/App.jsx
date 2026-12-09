import { Fragment, useState, useEffect } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  NavLink,
} from "react-router-dom";
import Login from "./components/Login";
import Mesas from "./components/Mesas";
import Ordenes from "./components/Ordenes";
import PasarelaPago from "./components/PasarelaPago";
import Entregas from "./components/Entregas";
import Turno from "./components/Turno";
import Gastos from "./components/Gastos";
import Inventario from "./components/inventario/Inventario";
import IndicadorTurno from "./components/IndicadorTurno";
import Admin from "./components/admin/Admin";
import MenuLateral from "./components/MenuLateral";
import TurnoProvider from "./context/TurnoProvider";
import { ShieldCheck } from "lucide-react";
import { obtenerToken } from "./API/http";
import { renovarSesion, cerrarSesionEnServidor } from "./API/usuariosApi";
import { debeRenovar, INTERVALO_REVISION_MS } from "./utils/sesion";
import { rolDeSesion, etiquetaDeRol } from "./utils/rol";

// Estilo de los enlaces del menú: resaltado el de la página actual
const claseEnlace = ({ isActive }) =>
  `px-3 py-1.5 rounded-lg transition-colors ${
    isActive
      ? "bg-slate-900 text-white"
      : "text-slate-500 hover:text-slate-900 hover:bg-slate-100"
  }`;

function App() {
  const [usuarioLogueado, setUsuarioLogueado] = useState(() => {
    try {
      const usuario = JSON.parse(localStorage.getItem("usuario_perrones"));
      // Una sesión guardada sin token (de antes de la autenticación) ya no sirve
      return usuario?.token ? usuario : null;
    } catch {
      return null;
    }
  });
  const [avisoSesion, setAvisoSesion] = useState("");

  // El servidor respondió 401 (token vencido o inválido): volvemos al login
  useEffect(() => {
    const alExpirarSesion = () => {
      setUsuarioLogueado(null);
      setAvisoSesion("Tu sesión expiró, inicia sesión de nuevo");
    };
    window.addEventListener("sesion-expirada", alExpirarSesion);
    return () => window.removeEventListener("sesion-expirada", alExpirarSesion);
  }, []);

  // Sesión corta: el token dura 15 minutos y se renueva solo mientras la app está en uso.
  // Se revisa cada minuto y al volver a la pestaña (por si el equipo estuvo dormido).
  const haySesion = Boolean(usuarioLogueado);
  useEffect(() => {
    if (!haySesion) return undefined;

    const revisar = () => {
      if (document.visibilityState === "visible" && debeRenovar(obtenerToken())) {
        renovarSesion();
      }
    };
    const alRenovar = (evento) => setUsuarioLogueado(evento.detail);

    revisar();
    const temporizador = setInterval(() => {
      if (debeRenovar(obtenerToken())) renovarSesion();
    }, INTERVALO_REVISION_MS);
    document.addEventListener("visibilitychange", revisar);
    window.addEventListener("focus", revisar);
    window.addEventListener("sesion-renovada", alRenovar);
    return () => {
      clearInterval(temporizador);
      document.removeEventListener("visibilitychange", revisar);
      window.removeEventListener("focus", revisar);
      window.removeEventListener("sesion-renovada", alRenovar);
    };
  }, [haySesion]);

  const manejarLogin = (datosUsuario) => {
    setUsuarioLogueado(datosUsuario);
    setAvisoSesion("");
    localStorage.setItem("usuario_perrones", JSON.stringify(datosUsuario));
  };

  const manejarLogout = () => {
    cerrarSesionEnServidor();
    setUsuarioLogueado(null);
    localStorage.removeItem("usuario_perrones");
  };

  if (!usuarioLogueado) {
    return <Login onLoginSuccess={manejarLogin} aviso={avisoSesion} />;
  }

  // El panel de administración solo lo ve el ADMIN (el servidor también lo exige)
  const rol = rolDeSesion(usuarioLogueado);
  const esAdmin = rol === "ADMIN";
  // El mesero solo toma pedidos de mesa: sin caja, turnos, cobros ni entregas
  const esMesero = rol === "MESERO";
  const Turnos = esMesero ? Fragment : TurnoProvider;

  return (
    <Turnos>
      <Router>
        <div className="min-h-screen bg-slate-50 text-slate-800 antialiased flex flex-col font-sans">
          <header className="border-b border-slate-200 bg-white px-8 py-4 flex justify-between items-center sticky top-0 z-10">
            <div className="flex items-center gap-4">
              <MenuLateral usuario={usuarioLogueado} esAdmin={esAdmin} esMesero={esMesero} onLogout={manejarLogout} />
              <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-6 h-6 text-slate-950" />
                Perrones{" "}
                <span className="text-sm font-normal text-slate-400">
                  | {esAdmin || esMesero ? etiquetaDeRol(rol) : "Caja"}
                </span>
              </h1>
            </div>
            <nav className="flex items-center gap-1 text-sm font-medium">
              <NavLink to="/" end className={claseEnlace}>
                Mesas
              </NavLink>
              {!esMesero && (
                <NavLink to="/entregas" className={claseEnlace}>
                  Entregas
                </NavLink>
              )}
            </nav>
            {esMesero ? <span /> : <IndicadorTurno />}
          </header>

          <main className="flex-1 p-8 max-w-7xl w-full mx-auto">
            <Routes>
              <Route path="/" element={<Mesas />} />
              <Route path="/pedido" element={<Ordenes />} />
              {!esMesero && <Route path="/pago" element={<PasarelaPago />} />}
              {!esMesero && <Route path="/entregas" element={<Entregas />} />}
              {!esMesero && <Route path="/turno" element={<Turno esAdmin={esAdmin} />} />}
              {!esMesero && <Route path="/gastos" element={<Gastos />} />}
              {!esMesero && <Route path="/inventario" element={<Inventario />} />}
              {esAdmin && <Route path="/admin/*" element={<Admin />} />}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </Router>
    </Turnos>
  );
}

export default App;
