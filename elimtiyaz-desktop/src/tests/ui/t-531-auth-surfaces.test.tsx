import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import "../../i18n/i18n";
import { ParticleEngine } from "../../shared/particle-engine";
import { ParticleCanvas } from "../../shared/ui/particle-canvas";
import { SplashScreen } from "../../features/auth/splash-screen";
import { UserPreferencesProvider } from "../../app/providers/user-preferences-provider";
import { TooltipProvider } from "../../shared/ui/tooltip";
import { LoginScreen } from "../../features/auth/login-screen";

vi.mock("../../app/providers/auth-provider", () => ({ useAuth: () => ({ signIn: vi.fn(), isLoading: false }) }));
vi.mock("../../app/providers/toast-provider", () => ({ useToast: () => ({ showError: vi.fn() }) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("T-531/T-589 — cohesive auth surfaces", () => {
  it.each(["login", "splash"])("%s clears trails transparently rather than painting a charcoal rectangle", async (surface) => {
    const operations: string[] = [];
    const ctx = {
      globalCompositeOperation: "source-over", fillStyle: "",
      setTransform: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
      fillRect() { operations.push(this.globalCompositeOperation); },
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    vi.spyOn(ParticleEngine.prototype, "initialize").mockResolvedValue(undefined);
    vi.spyOn(ParticleEngine.prototype, "step").mockReturnValue({ particles: [] } as unknown as ReturnType<ParticleEngine["step"]>);
    let frame: FrameRequestCallback | undefined;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frame = callback; return 1; });
    render(surface === "login" ? <ParticleCanvas /> : <SplashScreen onDone={vi.fn()} durationMs={60000} />);
    await waitFor(() => { expect(frame).toBeDefined(); });
    act(() => { frame!(0); });
    act(() => { frame!(2500); });
    expect(ParticleEngine.prototype.step).toHaveBeenLastCalledWith(2500);
    expect(ParticleEngine.prototype.initialize).toHaveBeenCalledWith(expect.objectContaining({
      pipeline: expect.objectContaining({ source: { url: "./school-mark.svg", alphaMask: true } }),
    }));
    expect(operations[0]).toBe("destination-out");
    expect(ctx.globalCompositeOperation).toBe("source-over");
  });

  it("empty sign-in hints cannot masquerade as a real account or an entered password", () => {
    render(<UserPreferencesProvider><TooltipProvider><LoginScreen /></TooltipProvider></UserPreferencesProvider>);
    expect(screen.getByLabelText("Adresse e-mail")).toHaveValue("");
    expect(screen.getByLabelText("Mot de passe")).toHaveValue("");
    expect(screen.getByPlaceholderText("nom@exemple.dz")).toBeTruthy();
    expect(screen.getByPlaceholderText("Votre mot de passe")).toBeTruthy();
    expect(screen.queryByPlaceholderText("••••••••")).toBeNull();
  });
});

// Missing assets must not resurrect the owner-retired lettermark.
it.each(["login", "splash"])("%s image failure keeps static identity without retrying a letter monogram", async (surface) => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ setTransform: vi.fn() } as unknown as CanvasRenderingContext2D);
  const initialize = vi.spyOn(ParticleEngine.prototype, "initialize").mockRejectedValue(new Error("Failed to load image"));
  vi.spyOn(console, "warn").mockImplementation(() => { /* Expected missing-asset diagnostic. */ });
  const { container } = render(surface === "login" ? <ParticleCanvas /> : <SplashScreen onDone={vi.fn()} durationMs={60000} />);
  await act(async () => { /* Flush the rejected initialization promise. */ });
  expect(initialize).toHaveBeenCalledTimes(1);
  expect(container.querySelector("canvas")).toHaveAttribute("data-particles-ready", "false");
});
