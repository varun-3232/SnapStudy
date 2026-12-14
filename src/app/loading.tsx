import { Loader2 } from "lucide-react";

export default function AppLoading() {
  return (
    <div className="min-h-screen bg-[#faf9f5] flex items-center justify-center">
      <div className="flex items-center gap-2.5 rounded-2xl border border-[#e5e2d9] bg-white px-5 py-3 shadow-sm text-sm text-[#636058]">
        <Loader2 className="h-4 w-4 animate-spin text-[#c96442]" />
        <span>Loading...</span>
      </div>
    </div>
  );
}
