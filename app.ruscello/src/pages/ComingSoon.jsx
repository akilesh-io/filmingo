import { useEffect } from "react";
import { useNavigate } from "react-router";
import { ArrowLeftIcon } from "@primer/octicons-react";
import { primaryButton } from "@/components/browse/styles";
import { setFocus } from "@/tv/navigation";
import TvButton from "@/tv/TvButton";
import useBackKey from "@/tv/useBackKey";

// Placeholder for a section that isn't built yet. Back returns home.
export default function ComingSoon({ title, children }) {
  const navigate = useNavigate();
  const goHome = () => navigate("/");
  useBackKey(goHome);
  useEffect(() => {
    setFocus("COMING_SOON_HOME");
  }, [title]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-neutral-950 px-6 pt-24 text-white">
      <div className="max-w-xl space-y-5 text-center">
        <p className="text-sm font-semibold uppercase tracking-widest text-secondaryLight">Coming soon</p>
        <h1 className="text-4xl font-bold">{title}</h1>
        <p className="text-lg text-neutral-300">{children}</p>
        <TvButton focusKey="COMING_SOON_HOME" className={`${primaryButton} mx-auto`} onClick={goHome}>
          <ArrowLeftIcon size={24} /> Back to Home
        </TvButton>
      </div>
    </div>
  );
}
