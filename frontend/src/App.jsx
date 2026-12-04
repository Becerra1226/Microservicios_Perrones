import { useState, useEffect } from "react";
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
import EnlaceTurno from "./components/EnlaceTurno";
import Admin from "./components/admin/Admin";
import MenuAdmin from "./components/admin/MenuAdmin";
import { ShieldCheck, LogOut } from "lucide-react";

// Lee el rol de la sesión. Si la sesión se guardó antes de que el login
// devolviera el rol, lo sacamos del propio token (JWT) para no depender de eso.
const rolDeSesion = (usuario) => {
  if (usuario?.rol) return usuario.rol;
  try {
    const carga = usuario?.token?.split(".")[1];
    if (!carga) return null;
    const json = atob(carga.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json).rol || null;
  } catch {
    return null;
  }
};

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

  const manejarLogin = (datosUsuario) => {
    setUsuarioLogueado(datosUsuario);
    setAvisoSesion("");
    localStorage.setItem("usuario_perrones", JSON.stringify(datosUsuario));
  };

  const manejarLogout = () => {
    setUsuarioLogueado(null);
    localStorage.removeItem("usuario_perrones");
  };

  if (!usuarioLogueado) {
    return <Login onLoginSuccess={manejarLogin} aviso={avisoSesion} />;
  }

  // El panel de administración solo lo ve el ADMIN (el servidor también lo exige)
  const rol = rolDeSesion(usuarioLogueado);
  const esAdmin = rol === "ADMIN";

  return (
    <Router>
      <div className="min-h-screen bg-slate-50 text-slate-800 antialiased flex flex-col font-sans">
        <header className="border-b border-slate-200 bg-white px-8 py-4 flex justify-between items-center sticky top-0 z-10">
          <div className="flex items-center gap-4">
            {esAdmin && <MenuAdmin />}
            <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-slate-950" />
              Perrones{" "}
              <span className="text-sm font-normal text-slate-400">
                | {esAdmin ? "Administrador" : "Caja"}
              </span>
            </h1>
          </div>
          <nav className="flex items-center gap-1 text-sm font-medium">
            <NavLink to="/" end className={claseEnlace}>
              Mesas
            </NavLink>
            <NavLink to="/entregas" className={claseEnlace}>
              Entregas
            </NavLink>
            <EnlaceTurno claseEnlace={claseEnlace} />
          </nav>
          <div className="flex items-center gap-6 text-sm text-slate-500">
            <span className="font-medium text-slate-900">
              Hola, {usuarioLogueado.nombre || "Usuario"}
            </span>
            <button
              onClick={manejarLogout}
              className="flex items-center gap-1.5 text-red-500 hover:text-red-700 font-medium cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Salir
            </button>
          </div>
        </header>

        <main className="flex-1 p-8 max-w-7xl w-full mx-auto">
          <Routes>
            <Route path="/" element={<Mesas />} />
            <Route path="/pedido" element={<Ordenes />} />
            {/* NUEVA RUTA: Agregamos la ruta para que React Router sepa dónde ir */}
            <Route path="/pago" element={<PasarelaPago />} />
            <Route path="/entregas" element={<Entregas />} />
            <Route path="/turno" element={<Turno />} />
            {esAdmin && <Route path="/admin/*" element={<Admin />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </Router>
  );
}

export default App;
