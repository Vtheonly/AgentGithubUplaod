import { useTranslation } from "react-i18next";
import { Button } from "../../shared/ui/button";
import { Input } from "../../shared/ui/input";

export type Mode = "open" | "install" | "capture";

export function OfflineSetup({ mode, change, capture, alias, setAlias, password, setPassword, directory = false }: {
  mode: Mode; change: (mode: Mode) => void; capture: boolean; directory?: boolean;
  alias: string; setAlias: (value: string) => void;
  password: string; setPassword: (value: string) => void;
}) {
  const { t } = useTranslation();
  const options: Mode[] = capture ? ["open", "install", "capture"] : ["open", "install"];
  return <>
    <div className="flex flex-wrap gap-2">
      {options.map(option => <Button key={option} type="button" aria-pressed={mode === option}
        variant={mode === option ? "default" : "outline"} onClick={() => change(option)}>
        {t("access." + option)}
      </Button>)}
    </div>
    <div className="space-y-1 text-sm leading-relaxed">
      {mode === "open" && !capture && <p>{t("access.first")} <strong>
        {["settings.title", "settings.sections.data", "settings.sections.sync", directory ? "access.directory" : "workstation.database"]
          .map(key => t(key)).join(" › ")}</strong>. {t(directory ? "access.directoryRights" : "access.schoolRights")}</p>}
      {mode === "capture" && <p>{t("access.online")}</p>}
      <p>{t(mode === "open" ? "access.existing" : "access.new")}</p>
    </div>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="text-sm">{t(directory ? "access.alias" : "workstation.alias")}
        <Input name="local-alias" maxLength={80} value={alias} onChange={e => setAlias(e.target.value)} />
      </label>
      <label className="text-sm">{t("workstation.password")}
        <Input name="local-secret" type="password" autoComplete="off" value={password}
          onChange={e => setPassword(e.target.value)} />
      </label>
    </div>
  </>;
}

export function storageFailure(error: unknown) {
  return error instanceof DOMException &&
    ["QuotaExceededError", "SecurityError", "InvalidStateError", "UnknownError", "VersionError"].includes(error.name);
}

export function validFile(file: File | undefined, ext: string, limit: number) {
  return !!file && file.size > 0 && file.size <= limit && file.name.toLowerCase().endsWith(ext);
}

export function TransferFile({ file, select, ext, limit }: {
  file?: File; select: (file?: File) => void; ext: string; limit: number;
}) {
  const { t } = useTranslation();
  return <div className="text-sm">
    <label className="flex cursor-pointer flex-wrap items-center gap-2 rounded-md bg-muted p-3 focus-within:ring-2">
      <input type="file" accept={ext} className="sr-only" aria-label={t("workstation.file")}
        onChange={e => select(e.target.files?.[0])} />
      <span className="font-semibold text-primary">{t("access.file")} ({ext})</span>
      <bdi className="break-all">{file?.name}</bdi>
    </label>
    {file && !validFile(file, ext, limit) &&
      <p role="alert">{t("access.badFile", { ext, limit: limit / 1048576 })}</p>}
  </div>;
}
