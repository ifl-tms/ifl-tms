import { LoginForm, OwnerSetupForm } from "./login-form";
import { userClient } from "@/lib/supabase/server";
import { Logo } from "@/components/brand";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/";
  const sb = await userClient();
  const { data: setup } = await sb.rpc("setup_needed");
  return (
    <main className="grid min-h-screen place-items-center bg-navy-900 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <div className="card p-6">
          {setup ? (
            <>
              <h1 className="mb-1 text-lg font-semibold">Create the owner account</h1>
              <p className="muted mb-5 text-sm">First-time setup. This account gets full control of IFL-TMS. Everyone else is invited from Settings → Users.</p>
              <OwnerSetupForm />
            </>
          ) : (
            <>
              <h1 className="mb-1 text-lg font-semibold">Sign in</h1>
              <p className="muted mb-5 text-sm">Intelligent Transportation Management System</p>
              {sp.e === "link" && <p className="mb-3 text-sm text-red-600">That link has expired or was already used.</p>}
              <LoginForm next={next} />
            </>
          )}
        </div>
        <p className="mt-6 text-center text-xs text-navy-200">I FREIGHT LOGISTICS LTD · 10335 Hwy 50, Vaughan, ON · 905-769-2003</p>
      </div>
    </main>
  );
}
