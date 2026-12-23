import Link from "next/link";
import RoleGuard from "@/components/RoleGuard";
import SearsVendorCatalog from "@/components/SearsVendorCatalog";
const roles = ["SUPERVISOR", "SUPERVISOR_VILLARREAL"];
export default function Page() {
  return <RoleGuard allowedRoles={roles}><main className="min-h-screen bg-neutral-100 p-4 md:p-8 text-neutral-900"><div className="max-w-6xl mx-auto space-y-4"><Link href="/supervisor" className="text-sm underline">Volver</Link><h1 className="text-2xl font-bold">Vendedores Sears</h1><SearsVendorCatalog /></div></main></RoleGuard>;
}
