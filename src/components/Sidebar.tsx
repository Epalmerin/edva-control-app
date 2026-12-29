"use client";

import Link from "next/link";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
import AccountSelector from "@/components/AccountSelector";
import { useEffect, useId, useState } from "react";
import navigation from "./SalesSidebar.module.css";

type SidebarProps = {
  userName?: string;
  role?: "ADMIN" | "RH";
  collapsible?: boolean;
};

export default function Sidebar({
  userName = "Administrador",
  role = "ADMIN",
  collapsible = false,
}: SidebarProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = "/";
  };

  const isAdmin = role === "ADMIN";
  const isRH = role === "RH";

  return (
    <>
    {collapsible && <header className={navigation.header}><Image src="/edva-logo.jpeg" alt="EDVA MKT & Publicidad" width={1483} height={1061} sizes="76px" /><button type="button" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(value => !value)}>{open ? "Cerrar menú ✕" : "Menú ☰"}</button></header>}
    <aside id={menuId} className={`w-72 min-h-screen bg-neutral-900 text-white p-6 flex flex-col ${collapsible ? `${navigation.aside} ${open ? navigation.open : ""}` : ""}`}>
      {isAdmin ? (
        <div className="mb-10 flex items-center justify-center rounded-xl bg-white p-3">
          <Image
            src="/edva-logo.jpeg"
            alt="EDVA MKT & Publicidad"
            width={1483}
            height={1061}
            sizes="200px"
            loading="eager"
            className="h-auto w-full max-w-[200px]"
          />
        </div>
      ) : (
        <div className="mb-10">
          <h1 className="text-4xl font-bold">
            ed<span className="text-red-500">va</span>
          </h1>
  
          <p className="text-red-400 tracking-[0.3em] text-xs mt-2">
            MKT & PUBLICIDAD
          </p>
        </div>
      )}

      <div className="mb-8">
        <p className="text-sm text-neutral-400">Bienvenido</p>
        <h2 className="font-semibold text-lg">{userName}</h2>

        {isRH && (
          <p className="text-xs text-neutral-400 mt-1">
            Recursos Humanos
          </p>
        )}
      </div>

      {isAdmin && <AccountSelector />}

      <nav className="flex flex-col gap-3 flex-1">
        {isAdmin && (
          <>
            <Link
              href="/admin"
              className="bg-red-500 hover:bg-red-600 transition px-4 py-3 rounded-xl font-medium"
            >
              Dashboard
            </Link>

            <Link
              href="/admin/attendance"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Asistencia
            </Link>

            <Link
              href="/admin/store-visits"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Rutas de tienda
            </Link>

            <Link
              href="/admin/sales"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Ventas
            </Link>

            <Link
              href="/admin/suburbia-catalog"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Catálogo Suburbia
            </Link>

            <Link
              href="/admin/sales-targets"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Metas de venta
            </Link>

            <Link
              href="/admin/intelligence/sears"
              className="bg-blue-900 hover:bg-blue-800 transition px-4 py-3 rounded-xl font-medium"
            >
              Inteligencia Sears
            </Link>

            <Link
              href="/admin/sears-letters"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Cartas Sears
            </Link>

            <Link
              href="/admin/recruitment"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Reclutamiento
            </Link>

            <Link
              href="/admin/incidences"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Incidencias
            </Link>

            <Link
              href="/admin/reports"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Reportes
            </Link>

            <Link
              href="/admin/employees"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Empleados
            </Link>

            <Link href="/admin/credentials" className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl">
              Credenciales
            </Link>

            <Link
              href="/admin/meal-reminders"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Avisos de comida
            </Link>

            <Link
              href="/admin/stores"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Tiendas
            </Link>

            <Link
              href="/admin/store-assignments"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Asignar tiendas
            </Link>

            <Link
              href="/admin/supervisor-visits"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Visitas supervisor
            </Link>
          </>
        )}

        {isRH && (
          <>
            <Link
              href="/rh"
              className="bg-red-500 hover:bg-red-600 transition px-4 py-3 rounded-xl font-medium"
            >
              Asistencia
            </Link>

            <Link href="/rh/credentials" className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl">
              Credenciales
            </Link>

            <Link
              href="/rh/incidences"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Incidencias
            </Link>

            <Link
              href="/rh/recruitment"
              className="bg-neutral-800 hover:bg-neutral-700 transition px-4 py-3 rounded-xl"
            >
              Reclutamiento
            </Link>
          </>
        )}
      </nav>

      <button
        onClick={handleLogout}
        className="mt-10 bg-white text-neutral-900 hover:bg-neutral-200 transition py-3 rounded-xl font-semibold"
      >
        Cerrar sesión
      </button>
    </aside>
    </>
  );
}
