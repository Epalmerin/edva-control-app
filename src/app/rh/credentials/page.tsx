import CredentialGenerator from "@/components/CredentialGenerator";
import RoleGuard from "@/components/RoleGuard";
const roles=["ADMIN","RH"];
export default function Page(){return <RoleGuard allowedRoles={roles}><CredentialGenerator role="RH"/></RoleGuard>;}
