import { useState, useEffect } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import Login from "./components/Login";
import Ordenes from "./components/Ordenes";
import PasarelaPago from "./components/PasarelaPago";
import { ShieldCheck, LogOut } from "lucide-react";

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

  return (
    <Router>
      <div className="min-h-screen bg-slate-50 text-slate-800 antialiased flex flex-col font-sans">
        <header className="border-b border-slate-200 bg-white px-8 py-4 flex justify-between items-center sticky top-0 z-10">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-slate-950" />
            Perrones{" "}
            <span className="text-sm font-normal text-slate-400">| Admin</span>
          </h1>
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
            <Route path="/" element={<Ordenes />} />
            {/* NUEVA RUTA: Agregamos la ruta para que React Router sepa dónde ir */}
            <Route path="/pago" element={<PasarelaPago />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </Router>
  );
}

export default App;
