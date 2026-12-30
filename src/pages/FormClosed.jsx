// Shown instead of a public form that was archived (30 Dec 2026) — the person may still have an old link
export default function FormClosed() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6" style={{ background: '#f5f6fb' }}>
      <div className="w-full max-w-sm rounded-2xl bg-white shadow-xl p-8 text-center">
        <h1 className="text-xl font-bold text-gray-800">This form is closed</h1>
        <p className="text-sm text-gray-500 mt-2">Nothing was sent. Please write to the person who gave you this link.</p>
      </div>
    </div>
  );
}
