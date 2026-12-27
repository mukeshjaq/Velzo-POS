import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="mx-auto max-w-2xl p-6 space-y-6">
      <h1 className="text-2xl font-bold">Velzo — 1-Shop Trial Hub</h1>
      <p className="text-sm text-neutral-600">
        Connected portals for <strong>#0mini Tea &amp; Bites</strong> (<code>0mini-chai</code>).
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Link href="/s/0mini-chai" className="rounded-xl border p-4 font-medium hover:bg-neutral-50">
          1. Customer Portal
        </Link>
        <Link href="/owner" className="rounded-xl border p-4 font-medium hover:bg-neutral-50">
          2. Owners Portal
        </Link>
        <Link href="/admin" className="rounded-xl border p-4 font-medium hover:bg-neutral-50">
          3. Admin Portal
        </Link>
      </div>
    </main>
  );
}
