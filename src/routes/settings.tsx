import { SectionIcon } from "@/components/SectionIcon";
import { createFileRoute, Navigate, useBlocker } from "@tanstack/react-router";
import { useIsGuest } from "@/hooks/useIsGuest";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useMembers } from "@/hooks/useMembers";
import { useAppStore } from "@/lib/store";
import { Pencil, Trash2 } from "lucide-react";
import { SaveButton } from "@/components/SaveButton";
import { PlannedEventEditRow, type PlannedEvent } from "@/components/PlannedEventEditRow";
import { sameAsSaved } from "@/lib/settingsDirty";
import { fmtMoney, fmtDate, convertToSgd } from "@/lib/format";
import { unlinkedMortgageProperties } from "@/lib/netWorthMath";
import { isCpfAccountType } from "@/lib/options";
import { recordConfigs } from "@/lib/recordConfigs";
import { restoreTrashRow, purgeTrashRowStorage } from "@/lib/mutations";
import { openFeedback } from "@/lib/feedback";
import { useFxRates } from "@/hooks/useFxRates";
import { useToday } from "@/lib/today";
import { isSurrenderValueVested } from "@/lib/lifetimeChartMath";
import { estateRows, fetchEstate } from "@/lib/estateData";
import { runFullExport, runFullBackupZip } from "@/lib/fullExport";
import { createDemoHousehold } from "@/lib/householdInvites";
import { useCurrentRole } from "@/lib/useCurrentRole";
import { useDateInputBuffer } from "@/hooks/useDateInputBuffer";
import { deleteAccount, HOUSEHOLD_BLOCKING_TABLES } from "@/lib/accountDeletion";
import { useAuthSession } from "@/hooks/useAuthSession";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { HashHighlight } from "@/components/HashHighlight";
import { AdvisorSharingSection } from "@/components/AdvisorSharingSection";
import { PasskeyManager } from "@/components/PasskeyManager";
import { InfoTip } from "@/components/InfoTip";

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
  head: () => ({ meta: [{ title: "Settings — FamilyHub SG" }] }),
});

// Sample-family guests have no Settings page (sign-out, account deletion, invites, exports live here).
function SettingsPage() {
  const isGuest = useIsGuest();
  if (isGuest) return <Navigate to="/" replace />;
  return <SettingsPageInner />;
}

function SettingsPageInner() {
  const qc = useQueryClient();
  const { data: members = [] } = useMembers();
  const activeHouseholdId = useAppStore((s) => s.activeHouseholdId);
  const setShareOpen = useAppStore((s) => s.setShareOpen);
  const { role: currentRole, householdName } = useCurrentRole();
  const isDemoHouseholdActive = householdName === "Demo Household — FamilyHub SG";
  const { user } = useAuthSession();
  // Bug fix (Aug 28, 2026): the extras tour ("More Tips & Tricks") walks
  // through an EXISTING loan record (status toggle, duplicate, reminders —
  // see EXTRAS_TOUR_STEPS in tourSteps.ts, all of which target elements
  // that only exist on an already-saved loan card). Confirmed by reading
  // driver.js's own source: with no loan record, every one of those
  // targets is genuinely missing from the DOM, and driver.js's own
  // waitForElement (5000ms) + skipMissingElement logic then waits out the
  // full 5 seconds per missing step — roughly 6 steps in a row — before
  // silently skipping each one. With the tour's dimming overlay covering
  // the whole screen and nothing visibly happening for ~30 seconds
  // straight, that reads exactly like the app has crashed, even though no
  // exception is actually thrown. Cheapest, lowest-risk fix: gate the
  // button itself on a real loan existing, rather than reworking the
  // entire extras tour to be meaningful with no data (its whole content
  // depends on having a real record to demonstrate on anyway).
  const { data: hasLoanForTour } = useQuery({
    queryKey: ["has-loan-for-tour", activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      if (!activeHouseholdId) return false;
      const { data, error } = await supabase
        .from("loans")
        .select("id")
        .eq("household_id", activeHouseholdId)
        .limit(1);
      if (error) throw error;
      return (data?.length ?? 0) > 0;
    },
  });
  const [householdNameInput, setHouseholdNameInput] = useState("");
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState("");
  const [deleteStep, setDeleteStep] = useState<"input" | "confirm">("input");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [generatingEstateDoc, setGeneratingEstateDoc] = useState(false);
  const [generatingFullExport, setGeneratingFullExport] = useState(false);
  const [generatingFullBackup, setGeneratingFullBackup] = useState(false);
  const { data: fxRates } = useFxRates();
  // Estate Summary doc generator (exportAssetSummaryDocx, defined below)
  // reads this via closure — it's an async event handler, not a hook, so it
  // can't call useToday() itself. Matches the household dashboard and
  // Insurance page: respects Test Mode's simulated date (see line ~950's own
  // "the whole app behaves as if today were the date you pick"), and is what
  // lets isSurrenderValueVested agree on this exact policy everywhere.
  const { today } = useToday();

  const { data: settings } = useQuery({
    queryKey: ["app_settings", activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("*")
        .eq("household_id", activeHouseholdId!)
        .maybeSingle();
      return data;
    },
  });

  const [familyName, setFamilyName] = useState("");
  const [simDate, setSimDate] = useState("");
  // Safari date-input fix (Aug 18, 2026) — see components/ui/date-input.tsx
  // for the root-cause writeup. This raw <input> keeps its own custom
  // styling (can't go through the shadcn <DateInput> without a visual
  // regression) but reuses the same buffering hook underneath.
  const simDateBuffer = useDateInputBuffer(simDate, setSimDate);
  const [monthlyIncome, setMonthlyIncome] = useState<string>("");
  const [monthlyExpenses, setMonthlyExpenses] = useState<string>("");
  const [retirementYear, setRetirementYear] = useState<string>("");
  const [cpfPayoutAge, setCpfPayoutAge] = useState<string>("65");
  const [cpfMonthlyPayout, setCpfMonthlyPayout] = useState<string>("");
  const [investmentGrowthRate, setInvestmentGrowthRate] = useState<string>("0");
  const [propertyAppreciationRate, setPropertyAppreciationRate] = useState<string>("0");
  const [inflationRate, setInflationRate] = useState<string>("0");
  const [planningHorizonAge, setPlanningHorizonAge] = useState<string>("85");

  const [theme, setTheme] = useState<"light" | "dark">(() =>
    typeof window !== "undefined" && document.documentElement.classList.contains("dark")
      ? "dark"
      : "light",
  );
  const [mortgageDays, setMortgageDays] = useState<string>("90");
  const [insuranceDays, setInsuranceDays] = useState<string>("60");
  const [fdDays, setFdDays] = useState<string>("30");
  const [warrantyDays, setWarrantyDays] = useState<string>("90");

  useEffect(() => {
    if (settings?.simulated_date) setSimDate(settings.simulated_date);
  }, [settings?.simulated_date]);

  useEffect(() => {
    if (householdName) setHouseholdNameInput(householdName);
  }, [householdName]);

  useEffect(() => {
    if (settings?.monthly_income != null) setMonthlyIncome(String(settings.monthly_income));
    if (settings?.monthly_expenses != null) setMonthlyExpenses(String(settings.monthly_expenses));
    if (settings?.retirement_year != null) setRetirementYear(String(settings.retirement_year));
    if (settings?.cpf_payout_age != null) setCpfPayoutAge(String(settings.cpf_payout_age));
    if (settings?.cpf_monthly_payout != null)
      setCpfMonthlyPayout(String(settings.cpf_monthly_payout));
    if (settings?.investment_growth_rate != null)
      setInvestmentGrowthRate(String(settings.investment_growth_rate));
    if (settings?.property_appreciation_rate != null)
      setPropertyAppreciationRate(String(settings.property_appreciation_rate));
    if (settings?.inflation_rate != null) setInflationRate(String(settings.inflation_rate));
    if (settings?.planning_horizon_age != null)
      setPlanningHorizonAge(String(settings.planning_horizon_age));
  }, [
    settings?.monthly_income,
    settings?.monthly_expenses,
    settings?.retirement_year,
    settings?.cpf_payout_age,
    settings?.cpf_monthly_payout,
    settings?.investment_growth_rate,
    settings?.property_appreciation_rate,
    settings?.inflation_rate,
    settings?.planning_horizon_age,
  ]);

  useEffect(() => {
    if (settings?.mortgage_days != null) setMortgageDays(String(settings.mortgage_days));
    if (settings?.insurance_days != null) setInsuranceDays(String(settings.insurance_days));
    if (settings?.fd_days != null) setFdDays(String(settings.fd_days));
    if (settings?.warranty_days != null) setWarrantyDays(String(settings.warranty_days));
  }, [
    settings?.mortgage_days,
    settings?.insurance_days,
    settings?.fd_days,
    settings?.warranty_days,
  ]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const save = useMutation({
    mutationFn: async (patch: any) => {
      if (!activeHouseholdId) throw new Error("Select a household first.");
      const { error } = await supabase
        .from("app_settings")
        .upsert({ household_id: activeHouseholdId, ...patch }, { onConflict: "household_id" });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["app_settings", activeHouseholdId] });
      toast.success("Saved");
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : "Could not save. Please try again.";
      toast.error(message);
    },
  });

  const renameHousehold = useMutation({
    mutationFn: async (name: string) => {
      if (!activeHouseholdId) throw new Error("Select a household first.");
      const trimmed = name.trim();
      if (!trimmed) throw new Error("Household name can't be empty.");
      const { data, error } = await supabase
        .from("households" as any)
        .update({ name: trimmed })
        .eq("id", activeHouseholdId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      // RLS blocks non-owners from matching any row here - Postgres reports
      // that as a normal 0-rows-updated success, not an error, so we check
      // explicitly rather than trusting the absence of `error` alone.
      if (!data) throw new Error("Only the household owner can rename it.");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["household-memberships"] });
      toast.success("Household renamed");
    },
    onError: (error: unknown) => {
      const message = error instanceof Error ? error.message : "Could not rename household.";
      toast.error(message);
    },
  });

  function handleProceedToConfirm() {
    if (!user?.email) {
      toast.error("Could not verify your account. Try refreshing the page.");
      return;
    }
    if (deleteConfirmEmail.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
      toast.error("That email doesn't match your account.");
      return;
    }
    setDeleteStep("confirm");
  }

  async function handleDeleteAccount() {
    if (!user?.email) {
      toast.error("Could not verify your account. Try refreshing the page.");
      return;
    }
    if (deleteConfirmEmail.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
      toast.error("That email doesn't match your account.");
      return;
    }
    setDeletingAccount(true);
    try {
      await deleteAccount({ data: { confirmEmail: deleteConfirmEmail } });
      toast.success("Account deleted.");
      await supabase.auth.signOut();
      // The root-level auth listener shows the sign-in screen automatically
      // once there's no session, same as the existing "Sign out" button -
      // no manual navigation needed.
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Could not delete account.";
      toast.error(message);
      setDeletingAccount(false);
    }
  }

  async function clearDemo() {
    if (!activeHouseholdId) {
      toast.error("Select a household first.");
      return;
    }
    if (!confirm("Are you sure? This cannot be undone.")) return;
    const tables = [
      "properties",
      "loans",
      "insurance_policies",
      "investments",
      "savings_accounts",
      "health_conditions",
    ];
    for (const t of tables) {
      const { error } = await supabase
        .from(t as any)
        .delete()
        .eq("is_demo", true)
        .eq("household_id", activeHouseholdId);
      if (error) {
        toast.error(`Couldn't clear ${t}: ${error.message}`);
        return;
      }
    }
    qc.invalidateQueries();
    toast.success("Demo data cleared");
  }

  async function exportFull() {
    if (!activeHouseholdId) {
      toast.error("Select a household first.");
      return;
    }
    setGeneratingFullExport(true);
    try {
      await runFullExport(activeHouseholdId, members);
      toast.success("Full export downloaded");
    } catch (err: any) {
      toast.error(err.message || "Could not generate export");
    } finally {
      setGeneratingFullExport(false);
    }
  }

  async function exportFullBackup() {
    if (!activeHouseholdId) {
      toast.error("Select a household first.");
      return;
    }
    setGeneratingFullBackup(true);
    try {
      const result = await runFullBackupZip(activeHouseholdId, members);
      if (result.missingCount > 0) {
        toast.success(
          `Backup downloaded (${result.totalFiles - result.missingCount} of ${result.totalFiles} files included — some couldn't be fetched)`,
        );
      } else {
        toast.success("Full backup downloaded");
      }
    } catch (err: any) {
      toast.error(err.message || "Could not generate backup");
    } finally {
      setGeneratingFullBackup(false);
    }
  }

  async function exportAssetSummaryDocx() {
    if (!activeHouseholdId) {
      toast.error("Select a household first.");
      return;
    }
    setGeneratingEstateDoc(true);
    try {
      // Sep 22 2026 -- bundled as a real dependency instead of fetched from
      // esm.sh at click-time (see package.json).
      const docxLib: any = await import("docx");
      const {
        Document,
        Packer,
        Paragraph,
        TextRun,
        HeadingLevel,
        Table,
        TableRow,
        TableCell,
        WidthType,
        VerticalAlign,
      } = docxLib;

      const filter = (q: any) => q.eq("household_id", activeHouseholdId);
      const [propsRes, loansRes, insRes, invRes, savRes, otherRes] = await Promise.all([
        filter(supabase.from("properties").select("*")),
        filter(supabase.from("loans").select("*")),
        filter(supabase.from("insurance_policies").select("*")),
        filter(supabase.from("investments").select("*")),
        filter(supabase.from("savings_accounts").select("*")),
        filter(supabase.from("other_assets").select("*")),
      ]);

      const estate = estateRows(await fetchEstate(activeHouseholdId!), members);
      const properties = propsRes.data ?? [];
      const loans = loansRes.data ?? [];
      const insurance = insRes.data ?? [];
      const investments = invRes.data ?? [];
      const savings = savRes.data ?? [];
      const otherAssets = otherRes.data ?? [];

      const memberById = new Map(members.map((m: any) => [m.id, m]));
      const ownerLabel = (memberId: string | null | undefined) => {
        if (!memberId) return "Joint / Household";
        const m = memberById.get(memberId);
        return m ? `${m.emoji ? m.emoji + " " : ""}${m.name}` : "Joint / Household";
      };

      const ownerKeys: (string | null)[] = [...members.map((m: any) => m.id), null];
      const PAGE_WIDTH_DXA = 9360;

      const cell = (text: string, opts: { bold?: boolean; width?: number } = {}) =>
        new TableCell({
          ...(opts.width ? { width: { size: opts.width, type: WidthType.DXA } } : {}),
          verticalAlign: VerticalAlign.CENTER,
          margins: { top: 50, bottom: 50, left: 100, right: 100 },
          children: [new Paragraph({ children: [new TextRun({ text, bold: !!opts.bold })] })],
        });

      const headerRow = (labels: string[], widths: number[]) =>
        new TableRow({
          tableHeader: true,
          cantSplit: true,
          children: labels.map((l, i) => cell(l, { bold: true, width: widths[i] })),
        });

      const dataRow = (values: string[], widths: number[], opts: { bold?: boolean } = {}) =>
        new TableRow({
          cantSplit: true,
          children: values.map((v, i) => cell(v, { ...opts, width: widths[i] })),
        });

      // Column widths follow the longest text in each column (never equal slices of the page),
      // so a short column like "Owner" does not waste space a long "Name" column needs.
      const columnWidths = (labels: string[], rows: string[][]) => {
        const weight = labels.map((l, i) => {
          const longest = Math.max(
            l.length * 0.8,
            ...rows.map((r) =>
              Math.max(
                ...String(r[i] ?? "")
                  .split("\n")
                  .map((x) => x.length),
              ),
            ),
          );
          return Math.min(38, Math.max(7, longest));
        });
        const sum = weight.reduce((a, b) => a + b, 0);
        const widths = weight.map((w) => Math.floor((PAGE_WIDTH_DXA * w) / sum));
        widths[widths.length - 1] += PAGE_WIDTH_DXA - widths.reduce((a, b) => a + b, 0);
        return widths;
      };

      const makeTable = (labels: string[], rows: string[][], totalRow?: string[]) => {
        const widths = columnWidths(labels, totalRow ? [...rows, totalRow] : rows);
        return new Table({
          width: { size: PAGE_WIDTH_DXA, type: WidthType.DXA },
          columnWidths: widths,
          rows: [
            headerRow(labels, widths),
            ...rows.map((r) => dataRow(r, widths)),
            ...(totalRow ? [dataRow(totalRow, widths, { bold: true })] : []),
          ],
        });
      };

      // Every foreign-currency amount in this document is converted to an
      // SGD equivalent using the same daily-cached rate the rest of the app
      // uses (see useFxRates) — standard practice for a Singapore asset/
      // estate summary, where a single total estate value is expected in
      // home currency. The original entered amount is always shown too, so
      // nothing is hidden — just supplemented with a converted figure.
      //
      // If a rate isn't cached yet for a currency (e.g. brand new
      // deployment), that item contributes $0 to every total rather than
      // being silently counted at face value — a wrong-currency total would
      // be worse than an incomplete one. Every such item is listed by name
      // in a note at the end of the document so nothing is quietly lost.
      const excludedForFx = new Set<string>();
      function toSgd(
        amount: number | null | undefined,
        currency: string | null | undefined,
        label: string,
      ): number {
        const amt = Number(amount) || 0;
        const cur = currency || "SGD";
        if (cur === "SGD" || amt === 0) return amt;
        const converted = convertToSgd(amt, cur, fxRates);
        if (converted == null) {
          excludedForFx.add(label);
          return 0;
        }
        return converted;
      }
      function fmtMoneyFx(
        amount: number | null | undefined,
        currency: string | null | undefined,
      ): string {
        if (amount == null || isNaN(Number(amount))) return "—";
        const cur = currency || "SGD";
        const base = fmtMoney(amount, cur);
        if (cur === "SGD") return base;
        const sgd = convertToSgd(Number(amount), cur, fxRates);
        return sgd != null ? `${base} (≈ ${fmtMoney(sgd)})` : `${base} (rate unavailable)`;
      }
      // Matches insurance.tsx's own treatment for a not-yet-vested policy, so
      // this doc's itemized row never contradicts its own Total row above it.
      function surrenderCell(p: any): string {
        if (p.surrender_value == null) return "—";
        if (isSurrenderValueVested(p, today)) return fmtMoneyFx(p.surrender_value, p.currency);
        return `From ${fmtDate(p.surrender_value_date)}`;
      }

      const children: any[] = [];

      children.push(
        new Paragraph({ text: "Asset & Liability Summary", heading: HeadingLevel.TITLE }),
      );
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `Generated ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} via FamilyHub SG`,
              italics: true,
              color: "666666",
            }),
          ],
        }),
      );
      children.push(new Paragraph({ text: "" }));
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: "This document is a reference summary of assets and liabilities recorded in FamilyHub SG. It is intended to assist with estate planning discussions and does NOT constitute a legal will or binding instruction. Always consult a qualified lawyer or financial advisor for legal estate planning. Foreign-currency amounts are converted to SGD using the most recently cached daily exchange rate — a reference estimate, not a valuation.",
              italics: true,
              color: "999999",
            }),
          ],
        }),
      );
      children.push(new Paragraph({ text: "" }));

      // Matches the same asset/liability definitions used on the dashboard's
      // Net Worth Breakdown — including insurance SURRENDER value (the cash
      // value if cancelled today) as an asset, not sum assured (a payout/
      // coverage amount, not counted toward net worth anywhere in this app).
      // isSurrenderValueVested keeps this doc consistent with the dashboard
      // for a policy whose capital isn't guaranteed/accessible yet (see
      // lib/lifetimeChartMath.ts) — a null surrender_value_date (every
      // policy entered before this field existed) behaves exactly as before.
      const totalAssetsVal =
        properties.reduce(
          (s: number, p: any) =>
            s +
            toSgd(
              p.current_value,
              p.currency,
              `${ownerLabel(p.member_id)} — ${p.name ?? "Property"}`,
            ),
          0,
        ) +
        investments.reduce(
          (s: number, i: any) =>
            s +
            toSgd(
              i.current_value,
              i.currency,
              `${ownerLabel(i.member_id)} — ${i.name ?? "Investment"}`,
            ),
          0,
        ) +
        savings.reduce(
          (s: number, a: any) =>
            s +
            toSgd(
              a.balance,
              a.currency,
              `${ownerLabel(a.member_id)} — ${a.institution ?? "Savings"}`,
            ),
          0,
        ) +
        otherAssets.reduce(
          (s: number, a: any) =>
            s +
            toSgd(
              a.estimated_value,
              a.currency,
              `${ownerLabel(a.member_id)} — ${a.name ?? "Other asset"}`,
            ),
          0,
        ) +
        insurance.reduce(
          (s: number, p: any) =>
            s +
            (isSurrenderValueVested(p, today)
              ? toSgd(
                  p.surrender_value,
                  p.currency,
                  `${ownerLabel(p.member_id)} — ${p.name ?? "Insurance"} (surrender value)`,
                )
              : 0),
          0,
        );
      // Loans-tab balances PLUS any property's own mortgage_balance that has no
      // linked Loans-tab row (same rule as the dashboard — see netWorthMath.ts).
      const totalLiabilitiesVal =
        loans.reduce(
          (s: number, l: any) =>
            s + toSgd(l.balance, l.currency, `${ownerLabel(l.member_id)} — ${l.bank ?? "Loan"}`),
          0,
        ) +
        // LEGACY safety net: old property mortgage fields; see src/lib/netWorthMath.ts
        unlinkedMortgageProperties(properties, loans).reduce(
          (s: number, p: any) =>
            s +
            toSgd(
              p.mortgage_balance,
              p.currency,
              `${ownerLabel(p.member_id)} — ${p.name ?? "Property"} (mortgage)`,
            ),
          0,
        );

      children.push(new Paragraph({ text: "Household Summary", heading: HeadingLevel.HEADING_1 }));
      children.push(
        makeTable(
          ["", "Amount (SGD)"],
          [
            ["Total assets", fmtMoney(totalAssetsVal)],
            ["Total liabilities", fmtMoney(totalLiabilitiesVal)],
            ["Net worth", fmtMoney(totalAssetsVal - totalLiabilitiesVal)],
          ],
        ),
      );
      children.push(new Paragraph({ text: "" }));

      for (const ownerId of ownerKeys) {
        const label = ownerLabel(ownerId);
        const ownProps = properties.filter((p: any) => (p.member_id ?? null) === ownerId);
        const ownLoans = loans.filter((l: any) => (l.member_id ?? null) === ownerId);
        const ownIns = insurance.filter((p: any) => (p.member_id ?? null) === ownerId);
        const ownInv = investments.filter((i: any) => (i.member_id ?? null) === ownerId);
        const ownSav = savings.filter((a: any) => (a.member_id ?? null) === ownerId);
        const ownOther = otherAssets.filter((a: any) => (a.member_id ?? null) === ownerId);
        const hasAny =
          ownProps.length ||
          ownLoans.length ||
          ownIns.length ||
          ownInv.length ||
          ownSav.length ||
          ownOther.length;
        if (!hasAny) continue;

        children.push(new Paragraph({ text: label, heading: HeadingLevel.HEADING_1 }));

        const ownAssetsSgd =
          ownProps.reduce(
            (s: number, p: any) =>
              s + toSgd(p.current_value, p.currency, `${label} — ${p.name ?? "Property"}`),
            0,
          ) +
          ownInv.reduce(
            (s: number, i: any) =>
              s + toSgd(i.current_value, i.currency, `${label} — ${i.name ?? "Investment"}`),
            0,
          ) +
          ownSav.reduce(
            (s: number, a: any) =>
              s + toSgd(a.balance, a.currency, `${label} — ${a.institution ?? "Savings"}`),
            0,
          ) +
          ownOther.reduce(
            (s: number, a: any) =>
              s + toSgd(a.estimated_value, a.currency, `${label} — ${a.name ?? "Other asset"}`),
            0,
          ) +
          ownIns.reduce(
            (s: number, p: any) =>
              s +
              (isSurrenderValueVested(p, today)
                ? toSgd(
                    p.surrender_value,
                    p.currency,
                    `${label} — ${p.name ?? "Insurance"} (surrender value)`,
                  )
                : 0),
            0,
          );
        const ownLiabilitiesSgd =
          ownLoans.reduce(
            (s: number, l: any) =>
              s + toSgd(l.balance, l.currency, `${label} — ${l.bank ?? "Loan"}`),
            0,
          ) +
          // LEGACY safety net: old property mortgage fields; see src/lib/netWorthMath.ts
          unlinkedMortgageProperties(ownProps, loans).reduce(
            (s: number, p: any) =>
              s +
              toSgd(
                p.mortgage_balance,
                p.currency,
                `${label} — ${p.name ?? "Property"} (mortgage)`,
              ),
            0,
          );
        children.push(
          makeTable(
            ["", "Amount (SGD)"],
            [
              ["Total assets", fmtMoney(ownAssetsSgd)],
              ["Total liabilities", fmtMoney(ownLiabilitiesSgd)],
              ["Net worth", fmtMoney(ownAssetsSgd - ownLiabilitiesSgd)],
            ],
          ),
        );
        children.push(new Paragraph({ text: "" }));

        if (ownProps.length) {
          children.push(new Paragraph({ text: "Properties", heading: HeadingLevel.HEADING_2 }));
          children.push(
            makeTable(
              ["Name", "Current value", "Beneficiary / intended for"],
              ownProps.map((p: any) => [
                p.name ?? "—",
                fmtMoneyFx(p.current_value, p.currency),
                p.beneficiary || "—",
              ]),
              [
                "Total",
                fmtMoney(
                  ownProps.reduce(
                    (s: number, p: any) =>
                      s + toSgd(p.current_value, p.currency, `${label} — ${p.name ?? "Property"}`),
                    0,
                  ),
                ),
                "",
              ],
            ),
          );
          children.push(new Paragraph({ text: "" }));
        }
        if (ownInv.length) {
          children.push(new Paragraph({ text: "Investments", heading: HeadingLevel.HEADING_2 }));
          children.push(
            makeTable(
              ["Name", "Type", "Current value"],
              ownInv.map((i: any) => [
                i.name ?? "—",
                i.group_name ?? "—",
                fmtMoneyFx(i.current_value, i.currency),
              ]),
              [
                "Total",
                "",
                fmtMoney(
                  ownInv.reduce(
                    (s: number, i: any) =>
                      s +
                      toSgd(i.current_value, i.currency, `${label} — ${i.name ?? "Investment"}`),
                    0,
                  ),
                ),
              ],
            ),
          );
          children.push(new Paragraph({ text: "" }));
        }
        if (ownSav.length) {
          const ownLiquidSav = ownSav.filter((a: any) => !isCpfAccountType(a.account_type));
          const ownCpfSav = ownSav.filter((a: any) => isCpfAccountType(a.account_type));
          if (ownLiquidSav.length) {
            children.push(new Paragraph({ text: "Savings", heading: HeadingLevel.HEADING_2 }));
            children.push(
              makeTable(
                ["Institution", "Account type", "Balance"],
                ownLiquidSav.map((a: any) => [
                  a.institution ?? "—",
                  a.account_type ?? "—",
                  fmtMoneyFx(a.balance, a.currency),
                ]),
                [
                  "Total",
                  "",
                  fmtMoney(
                    ownLiquidSav.reduce(
                      (s: number, a: any) =>
                        s +
                        toSgd(a.balance, a.currency, `${label} — ${a.institution ?? "Savings"}`),
                      0,
                    ),
                  ),
                ],
              ),
            );
            children.push(new Paragraph({ text: "" }));
          }
          if (ownCpfSav.length) {
            children.push(new Paragraph({ text: "CPF", heading: HeadingLevel.HEADING_2 }));
            children.push(
              makeTable(
                ["Institution", "Account type", "Balance"],
                ownCpfSav.map((a: any) => [
                  a.institution ?? "—",
                  a.account_type ?? "—",
                  fmtMoneyFx(a.balance, a.currency),
                ]),
                [
                  "Total",
                  "",
                  fmtMoney(
                    ownCpfSav.reduce(
                      (s: number, a: any) =>
                        s +
                        toSgd(a.balance, a.currency, `${label} — ${a.institution ?? "Savings"}`),
                      0,
                    ),
                  ),
                ],
              ),
            );
            children.push(new Paragraph({ text: "" }));
          }
        }
        if (ownOther.length) {
          children.push(new Paragraph({ text: "Other Assets", heading: HeadingLevel.HEADING_2 }));
          children.push(
            makeTable(
              ["Name", "Category", "Estimated value"],
              ownOther.map((a: any) => [
                a.name ?? "—",
                a.category ?? "—",
                fmtMoneyFx(a.estimated_value, a.currency),
              ]),
              [
                "Total",
                "",
                fmtMoney(
                  ownOther.reduce(
                    (s: number, a: any) =>
                      s +
                      toSgd(a.estimated_value, a.currency, `${label} — ${a.name ?? "Other asset"}`),
                    0,
                  ),
                ),
              ],
            ),
          );
          children.push(new Paragraph({ text: "" }));
        }
        if (ownIns.length) {
          children.push(
            new Paragraph({ text: "Insurance Policies", heading: HeadingLevel.HEADING_2 }),
          );
          children.push(
            makeTable(
              ["Policy", "Provider", "Sum assured", "Surrender value", "Beneficiary"],
              ownIns.map((p: any) => [
                p.name ?? "—",
                p.provider || "—",
                fmtMoneyFx(p.sum_assured, p.currency),
                surrenderCell(p),
                p.beneficiary || "—",
              ]),
              [
                "Total",
                "",
                "",
                fmtMoney(
                  ownIns.reduce(
                    (s: number, p: any) =>
                      s +
                      (isSurrenderValueVested(p, today)
                        ? toSgd(
                            p.surrender_value,
                            p.currency,
                            `${label} — ${p.name ?? "Insurance"} (surrender value)`,
                          )
                        : 0),
                    0,
                  ),
                ),
                "",
              ],
            ),
          );
          children.push(new Paragraph({ text: "" }));
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: "Sum assured is the policy's payout/coverage amount and is not included in the Net Worth total above. Surrender value — the cash value if the policy were cancelled today — is what counts toward Net Worth, consistent with the Home dashboard.",
                  italics: true,
                  color: "999999",
                  size: 16,
                }),
              ],
            }),
          );
          children.push(new Paragraph({ text: "" }));
        }
        if (ownLoans.length) {
          children.push(
            new Paragraph({ text: "Liabilities (Loans)", heading: HeadingLevel.HEADING_2 }),
          );
          children.push(
            makeTable(
              ["Bank", "Purpose", "Outstanding balance"],
              ownLoans.map((l: any) => [
                l.bank ?? "—",
                l.purpose || "—",
                fmtMoneyFx(l.balance, l.currency),
              ]),
              [
                "Total",
                "",
                fmtMoney(
                  ownLoans.reduce(
                    (s: number, l: any) =>
                      s + toSgd(l.balance, l.currency, `${label} — ${l.bank ?? "Loan"}`),
                    0,
                  ),
                ),
              ],
            ),
          );
          children.push(new Paragraph({ text: "" }));
        }
      }

      if (excludedForFx.size > 0) {
        children.push(new Paragraph({ text: "" }));
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `Note: no cached exchange rate was available for the following item(s), so they are shown at their original amount only and contribute $0 to every SGD total above (never counted at face value in the wrong currency): ${Array.from(excludedForFx).join("; ")}.`,
                italics: true,
                color: "999999",
                size: 16,
              }),
            ],
          }),
        );
      }

      // Estate planning: one block per document, which stays readable for any family size.
      children.push(
        new Paragraph({ text: "Estate Planning", heading: HeadingLevel.HEADING_1, keepNext: true }),
      );
      for (const r of estate) {
        children.push(
          new Paragraph({ text: r.document, heading: HeadingLevel.HEADING_2, keepNext: true }),
        );
        const lines = [`Done: ${r.done}`, `Not yet: ${r.notYet}`];
        if (r.link) lines.push(`Link or where it's kept: ${r.link}`);
        if (r.comment) lines.push(...`Comment: ${r.comment}`.split("\n"));
        children.push(
          new Paragraph({
            keepLines: true,
            children: lines.map((text, i) => new TextRun({ text, break: i ? 1 : 0 })),
          }),
        );
      }

      const doc = new Document({
        sections: [
          {
            properties: {
              page: {
                size: { width: 12240, height: 15840 },
                margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
              },
            },
            children,
          },
        ],
      });

      const blob = await Packer.toBlob(doc);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `familyhubsg-asset-summary-${new Date().toISOString().slice(0, 10)}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Asset summary downloaded");
    } catch (err: any) {
      toast.error(err.message || "Could not generate document");
    } finally {
      setGeneratingEstateDoc(false);
    }
  }

  const { data: hasDemoData } = useQuery({
    queryKey: ["has-demo-data", activeHouseholdId],
    enabled: !!activeHouseholdId,
    queryFn: async () => {
      const tables = [
        "properties",
        "loans",
        "insurance_policies",
        "investments",
        "savings_accounts",
      ];
      const results = await Promise.all(
        tables.map((t) =>
          supabase
            .from(t as any)
            .select("id", { count: "exact", head: true })
            .eq("is_demo", true)
            .eq("household_id", activeHouseholdId!),
        ),
      );
      return results.some((r) => (r.count ?? 0) > 0);
    },
  });

  const { data: demoHousehold } = useQuery({
    queryKey: ["demo-household", activeHouseholdId],
    queryFn: async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;
      const { data } = await supabase
        .from("household_users" as any)
        .select("household_id, households(id, name)")
        .eq("user_id", user.id);
      const found = (data ?? []).find(
        (m: any) => m.households?.name === "Demo Household — FamilyHub SG",
      );
      return found ? found.households : null;
    },
  });

  const setActiveHouseholdId = useAppStore((s) => s.setActiveHouseholdId);
  const [creatingDemo, setCreatingDemo] = useState(false);

  async function handleCreateDemo() {
    setCreatingDemo(true);
    try {
      const result = await createDemoHousehold();
      // Bug fix (July 2026): AppHeader has a safety-net effect that resets
      // activeHouseholdId back to the user's first household whenever the
      // current selection isn't found in ITS OWN household list — needed
      // for a different, earlier bug (a stale id left over after being
      // removed from a household). That effect raced with this handler:
      // setting the demo id before AppHeader's list had re-fetched made
      // the effect see an "invalid" selection and immediately revert it,
      // a fraction of a second before the list caught up — so the demo
      // household never stayed selected until you opened the dropdown
      // yourself. Await that specific list's refetch first so it already
      // contains the new demo household before switching to it.
      await qc.invalidateQueries({ queryKey: ["household-memberships"] });
      setActiveHouseholdId(result.householdId);
      qc.invalidateQueries();
      toast.success(
        "Demo Household ready — you're now viewing it. Switch back anytime via the dropdown.",
      );
    } catch (err: any) {
      toast.error(err.message || "Could not create demo household.");
    } finally {
      setCreatingDemo(false);
    }
  }

  async function switchToDemoHousehold() {
    if (!demoHousehold) return;
    setActiveHouseholdId((demoHousehold as any).id);
    toast.success("Switched to Demo Household.");
  }

  async function deleteDemoHousehold() {
    if (!demoHousehold) return;
    if (!confirm("Delete the Demo Household and all its sample data? This cannot be undone."))
      return;
    const demoId = (demoHousehold as any).id;
    // Was previously a hand-copied 8-table list missing 9 of the 16 tables
    // that actually block a household delete (gobag_items, inventory_*,
    // rate schedules, documents, history, reminders) — a demo household
    // that had been used to explore those tabs would fail to fully delete,
    // silently, since nothing here checked for errors. Now reuses the same
    // canonical list already verified for real account deletion.
    for (const t of HOUSEHOLD_BLOCKING_TABLES) {
      const { error } = await supabase
        .from(t as any)
        .delete()
        .eq("household_id", demoId);
      if (error) {
        toast.error(`Couldn't clear ${t}: ${error.message}`);
        return;
      }
    }
    // Nov 22 2026: the household is deleted WHILE you are still its owner, and
    // its membership rows go with it (household_users has ON DELETE CASCADE).
    // This used to remove your membership first: the database's clean-up
    // trigger (trg_cleanup_orphaned_household) then deleted the empty household
    // by itself, so the delete below found nothing and showed a false "Nothing
    // was deleted" error even though everything was gone. Deleting the household
    // itself while you can still see it keeps the "nothing was deleted" check
    // meaningful: it can now only mean a real permission problem.
    const { data, error: hErr } = await supabase
      .from("households" as any)
      .delete()
      .eq("id", demoId)
      .select("id")
      .maybeSingle();
    if (hErr) {
      toast.error(hErr.message);
      return;
    }
    if (!data) {
      toast.error("Nothing was deleted — you may not have permission to remove this household.");
      return;
    }
    if (activeHouseholdId === demoId) {
      const { data: memberships } = await supabase
        .from("household_users" as any)
        .select("household_id")
        .neq("household_id", demoId);
      const firstReal = (memberships ?? [])[0]?.household_id ?? null;
      setActiveHouseholdId(firstReal);
    }
    qc.invalidateQueries();
    toast.success("Demo Household deleted.");
  }

  const currency = settings?.currency ?? "SGD";
  const inc = parseFloat(monthlyIncome) || 0;
  const exp = parseFloat(monthlyExpenses) || 0;
  const surplus = inc - exp;
  const surplusColor = surplus >= 0 ? "text-settled" : "text-urgent";
  const showSurplus = inc > 0 || exp > 0;

  // "Has the person typed something different from what is saved?" per block.
  // Drives the grey/active Save buttons and the leave-page warning.
  const familyDirty = familyName !== "" && familyName !== (settings?.family_name ?? "");
  const householdNameDirty = !!householdName && householdNameInput.trim() !== householdName.trim();
  const financesDirty =
    !sameAsSaved(monthlyIncome, settings?.monthly_income, 0) ||
    !sameAsSaved(monthlyExpenses, settings?.monthly_expenses, 0);
  const assumptionsDirty =
    !sameAsSaved(retirementYear, settings?.retirement_year, null, true) ||
    !sameAsSaved(cpfPayoutAge, settings?.cpf_payout_age, 65, true) ||
    !sameAsSaved(cpfMonthlyPayout, settings?.cpf_monthly_payout, 0) ||
    !sameAsSaved(investmentGrowthRate, settings?.investment_growth_rate, 0) ||
    !sameAsSaved(propertyAppreciationRate, settings?.property_appreciation_rate, 0) ||
    !sameAsSaved(inflationRate, settings?.inflation_rate, 0) ||
    !sameAsSaved(planningHorizonAge, settings?.planning_horizon_age, 85, true);
  const alertsDirty =
    !sameAsSaved(mortgageDays, settings?.mortgage_days, 90, true) ||
    !sameAsSaved(insuranceDays, settings?.insurance_days, 60, true) ||
    !sameAsSaved(fdDays, settings?.fd_days, 30, true) ||
    !sameAsSaved(warrantyDays, settings?.warranty_days, 90, true);
  const anyUnsaved =
    familyDirty || householdNameDirty || financesDirty || assumptionsDirty || alertsDirty;

  // Ask before leaving this page (other tab, back button, closing the browser)
  // with typed-but-unsaved changes. Moving within this same page is not blocked.
  useBlocker({
    shouldBlockFn: ({ current, next }) => {
      if (!anyUnsaved) return false;
      if (current.pathname === next.pathname) return false;
      return !window.confirm("You have unsaved changes on this page. Leave without saving?");
    },
    enableBeforeUnload: () => anyUnsaved,
  });

  return (
    <div className="space-y-5 pb-6">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>

      {/* Family */}
      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-bold">Family</h2>
        <label className="block text-xs font-medium text-muted-foreground">Family name</label>
        <input
          className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
          defaultValue={settings?.family_name ?? ""}
          onChange={(e) => setFamilyName(e.target.value)}
        />
        <p className="mt-1 text-[11px] text-muted-foreground">Shown as the app's header title.</p>
        <SaveButton
          dirty={familyDirty}
          pending={save.isPending}
          onClick={() => save.mutate({ family_name: familyName || settings?.family_name })}
        />

        {currentRole === "owner" && (
          <div className="mt-4 border-t border-border/40 pt-4">
            <label className="block text-xs font-medium text-muted-foreground">
              Household name
            </label>
            <input
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              value={householdNameInput}
              onChange={(e) => setHouseholdNameInput(e.target.value)}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              Shown in the household switcher and Share dialog, to everyone with access.
            </p>
            <SaveButton
              dirty={householdNameDirty}
              pending={renameHousehold.isPending}
              onClick={() => renameHousehold.mutate(householdNameInput)}
            />
          </div>
        )}

        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Members
            </span>
            <a href="/members" className="text-xs font-semibold text-primary">
              Manage →
            </a>
          </div>
          <ul className="space-y-1.5">
            {members.map((m) => (
              <li
                key={m.id}
                className="flex items-center gap-3 rounded-lg bg-background/50 px-3 py-2 text-sm"
              >
                <span className="h-3 w-3 rounded-full" style={{ background: m.color }} />
                <span className="flex-1 font-medium">{m.name}</span>
                <span className="text-xs text-muted-foreground">{m.short_name}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <AdvisorSharingSection />

      {/* Household Finances */}
      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-bold">Household Finances</h2>
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-muted-foreground">
              Monthly income ({currency})
            </label>
            <input
              type="number"
              min="0"
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              placeholder="e.g. 12000"
              value={monthlyIncome}
              onChange={(e) => setMonthlyIncome(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground">
              Monthly expenses ({currency})
            </label>
            <input
              type="number"
              min="0"
              className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              placeholder="e.g. 6000"
              value={monthlyExpenses}
              onChange={(e) => setMonthlyExpenses(e.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Exclude loan repayments and insurance premiums (counted automatically).
            </p>
          </div>
          {showSurplus && (
            <div className="rounded-lg bg-background/50 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Discretionary surplus: </span>
              <span className={`font-semibold ${surplusColor}`}>
                {currency} {surplus.toLocaleString()}
              </span>
              <span className="text-xs text-muted-foreground"> / month</span>
            </div>
          )}
        </div>
        <SaveButton
          dirty={financesDirty}
          pending={save.isPending}
          onClick={() =>
            save.mutate({
              monthly_income: parseFloat(monthlyIncome) || 0,
              monthly_expenses: parseFloat(monthlyExpenses) || 0,
            })
          }
        />
      </section>

      {/* Projection Assumptions */}
      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center gap-1.5">
          <h2 className="text-sm font-bold">Projection Assumptions</h2>
          <InfoTip label="About projection assumptions">
            Used only for the Lifetime Net Worth chart. Rates are annual percentages. This is one
            shared set for the whole household, so with several earners treat it as a combined
            estimate.
          </InfoTip>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground">
                Retirement year
              </label>
              <input
                type="number"
                min="2024"
                max="2100"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="e.g. 2045"
                value={retirementYear}
                onChange={(e) => setRetirementYear(e.target.value)}
              />
              <p className="mt-0.5 text-[10px] text-muted-foreground">Salary stops this year</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground">
                Planning horizon (age)
              </label>
              <input
                type="number"
                min="60"
                max="120"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="85"
                value={planningHorizonAge}
                onChange={(e) => setPlanningHorizonAge(e.target.value)}
              />
              <p className="mt-0.5 text-[10px] text-muted-foreground">For the oldest member</p>
            </div>
          </div>
          <div className="grid grid-cols-2 items-start gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground">
                CPF payout age
              </label>
              <input
                type="number"
                min="55"
                max="75"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="65"
                value={cpfPayoutAge}
                onChange={(e) => setCpfPayoutAge(e.target.value)}
              />
              <p className="mt-0.5 text-[10px] text-muted-foreground">For the oldest member</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground">
                CPF payout (SGD/mth)
              </label>
              <input
                type="number"
                min="0"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="e.g. 1500"
                value={cpfMonthlyPayout}
                onChange={(e) => setCpfMonthlyPayout(e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-3 items-start gap-3">
            <div>
              <label className="block min-h-[2rem] text-xs font-medium text-muted-foreground">
                Investment growth (%)
              </label>
              <input
                type="number"
                min="0"
                max="30"
                step="0.5"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="0"
                value={investmentGrowthRate}
                onChange={(e) => setInvestmentGrowthRate(e.target.value)}
              />
            </div>
            <div>
              <label className="block min-h-[2rem] text-xs font-medium text-muted-foreground">
                Property growth (%)
              </label>
              <input
                type="number"
                min="0"
                max="20"
                step="0.5"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="0"
                value={propertyAppreciationRate}
                onChange={(e) => setPropertyAppreciationRate(e.target.value)}
              />
            </div>
            <div>
              <label className="block min-h-[2rem] text-xs font-medium text-muted-foreground">
                Inflation (%)
              </label>
              <input
                type="number"
                min="0"
                max="20"
                step="0.5"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="0"
                value={inflationRate}
                onChange={(e) => setInflationRate(e.target.value)}
              />
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                Grows living expenses &amp; property running costs only
              </p>
            </div>
          </div>
        </div>
        <SaveButton
          dirty={assumptionsDirty}
          pending={save.isPending}
          onClick={() =>
            save.mutate({
              retirement_year: parseInt(retirementYear) || null,
              cpf_payout_age: parseInt(cpfPayoutAge) || 65,
              cpf_monthly_payout: parseFloat(cpfMonthlyPayout) || 0,
              investment_growth_rate:
                investmentGrowthRate === "" ? 0 : parseFloat(investmentGrowthRate),
              property_appreciation_rate:
                propertyAppreciationRate === "" ? 0 : parseFloat(propertyAppreciationRate),
              inflation_rate: inflationRate === "" ? 0 : parseFloat(inflationRate),
              planning_horizon_age: parseInt(planningHorizonAge) || 85,
            })
          }
        />
      </section>

      {/* Planned Events */}
      <PlannedEvents householdId={activeHouseholdId} currency={currency} />

      {/* Appearance */}
      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-bold">Appearance</h2>
        <div className="flex items-center justify-between text-sm">
          <span>Dark mode</span>
          <button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className={`relative h-6 w-11 rounded-full transition-colors duration-200 ${theme === "dark" ? "bg-green-500" : "bg-gray-300"}`}
            aria-pressed={theme === "dark"}
            aria-label="Toggle dark mode"
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all duration-200 ${theme === "dark" ? "left-5" : "left-0.5"}`}
            />
          </button>
        </div>
      </section>

      {/* Alerts & Reminders */}
      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-bold">Alerts & Reminders</h2>
        <p className="mb-3 text-xs text-muted-foreground">
          Days before a date to start showing it on the Home dashboard and bell.
        </p>
        {[
          {
            key: "mortgage_days",
            label: "Mortgage repricing alert",
            value: mortgageDays,
            set: setMortgageDays,
          },
          {
            key: "insurance_days",
            label: "Insurance renewal alert",
            value: insuranceDays,
            set: setInsuranceDays,
          },
          { key: "fd_days", label: "Fixed Deposit maturity alert", value: fdDays, set: setFdDays },
          {
            key: "warranty_days",
            label: "Warranty expiry alert",
            value: warrantyDays,
            set: setWarrantyDays,
          },
        ].map((r) => (
          <div key={r.key} className="flex items-center justify-between py-1.5 text-sm">
            <span>{r.label}</span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                value={r.value}
                onChange={(e) => r.set(e.target.value)}
                className="h-7 w-16 rounded-md border border-input bg-background px-2 text-right text-sm"
              />
              <span className="text-xs text-muted-foreground">days before</span>
            </div>
          </div>
        ))}
        <SaveButton
          dirty={alertsDirty}
          pending={save.isPending}
          onClick={() =>
            save.mutate({
              mortgage_days: parseInt(mortgageDays) || 90,
              insurance_days: parseInt(insuranceDays) || 60,
              fd_days: parseInt(fdDays) || 30,
              warranty_days: parseInt(warrantyDays) || 90,
            })
          }
        />
      </section>

      {/* Test Mode */}
      <section className="rounded-2xl border border-review/40 bg-review-soft/30 p-4">
        <h2 className="mb-1 text-sm font-bold">Test Mode</h2>
        <p className="mb-3 text-xs text-muted-foreground">
          Pretend today is this date, to test alerts.
        </p>
        <input
          type="date"
          className="w-full max-w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
          value={simDateBuffer.local}
          onChange={simDateBuffer.handleChange}
        />
        <div className="mt-3 flex gap-2">
          <button
            className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"
            onClick={() => {
              if (simDate) save.mutate({ simulated_date: simDate });
            }}
          >
            Apply
          </button>
          <button
            className="rounded-lg border border-border px-3 py-2 text-xs font-semibold"
            onClick={() => {
              simDateBuffer.clear();
              save.mutate({ simulated_date: null });
            }}
          >
            Clear
          </button>
        </div>
      </section>

      {/* Data */}
      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-bold">Data</h2>
        <div className="flex flex-col gap-2">
          <button
            onClick={exportFull}
            disabled={generatingFullExport}
            className="rounded-lg border border-border px-3 py-2 text-sm font-semibold"
          >
            {generatingFullExport ? "Generating…" : "Export everything (Excel)"}
          </button>
          <button
            onClick={exportFullBackup}
            disabled={generatingFullBackup}
            className="rounded-lg border border-border px-3 py-2 text-sm font-semibold"
          >
            {generatingFullBackup
              ? "Downloading files, this can take a moment…"
              : "Download full backup (Excel + all photos & documents, .zip)"}
          </button>
          <p className="px-1 text-[11px] text-muted-foreground">
            "Export everything" is a spreadsheet. "Full backup" also includes your actual files.
          </p>
          <HashHighlight id="export-summary">
            <button
              onClick={exportAssetSummaryDocx}
              disabled={generatingEstateDoc}
              className="w-full rounded-lg border border-border px-3 py-2 text-sm font-semibold"
            >
              {generatingEstateDoc ? "Generating…" : "Export Asset & Liability Summary (.docx)"}
            </button>
          </HashHighlight>
          {hasDemoData && (
            <button
              onClick={clearDemo}
              className="rounded-lg border border-urgent/40 px-3 py-2 text-sm font-semibold text-urgent"
            >
              Remove sample data
            </button>
          )}
        </div>
      </section>

      {/* Guided Tour — the walkthrough adds a real record, which a Viewer
          can't save (AddRecordFab hides itself for that role), so it isn't
          offered here for that role; same reasoning as the auto-welcome
          screen (TourWelcomeScreen.tsx) and the defensive check inside
          GuidedTour.tsx itself. Only this section is gated — nothing else
          on this line or in this file is touched. */}
      {currentRole !== "viewer" && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-bold">Guided Tour</h2>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => useAppStore.getState().startTour("core")}
              disabled={isDemoHouseholdActive}
              className="rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
            >
              Take the Tour
            </button>
            <button
              onClick={() => useAppStore.getState().startTour("extras")}
              disabled={!hasLoanForTour || isDemoHouseholdActive}
              title={
                hasLoanForTour
                  ? undefined
                  : 'Add a loan first (via "Take the Tour") — this walkthrough needs a real entry to show you around'
              }
              className="rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
            >
              More Tips & Tricks
            </button>
          </div>
          {isDemoHouseholdActive ? (
            <p className="mt-2 text-xs text-muted-foreground">
              The tour adds a real record, so it runs in your own household, not the Demo Household.
              Switch back to your household to take it.
            </p>
          ) : (
            !hasLoanForTour && (
              <p className="mt-2 text-xs text-muted-foreground">
                Add a loan first to see these tips.
              </p>
            )
          )}
        </section>
      )}

      {/* Feedback opens in the app (FeedbackBox). */}
      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="text-sm font-bold">Beta feedback</h2>
          <span className="rounded-full bg-review px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-review-foreground">
            Beta
          </span>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          FamilyHub SG is in beta. Specific feedback helps most: what confused you, and where.
        </p>
        <button
          type="button"
          onClick={openFeedback}
          className="inline-block rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          Share feedback
        </button>
      </section>

      {/* Demo Mode */}
      <section className="rounded-2xl border border-review/40 bg-review-soft/20 p-4">
        <h2 className="mb-1 text-sm font-bold">Demo Mode</h2>
        <p className="mb-3 text-xs text-muted-foreground">
          A separate household with sample data, for showing the app without your real records.
        </p>
        {!demoHousehold ? (
          <button
            onClick={handleCreateDemo}
            disabled={creatingDemo}
            className="w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {creatingDemo ? "Creating…" : "Create Demo Household"}
          </button>
        ) : (
          <div className="flex flex-col gap-2">
            {activeHouseholdId !== (demoHousehold as any).id && (
              <button
                onClick={switchToDemoHousehold}
                className="w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
              >
                Switch to Demo Household
              </button>
            )}
            {activeHouseholdId === (demoHousehold as any).id && (
              <p className="rounded-lg bg-review-soft px-3 py-2 text-center text-xs font-semibold text-review-foreground">
                You are currently viewing the Demo Household
              </p>
            )}
            <button
              onClick={deleteDemoHousehold}
              className="w-full rounded-lg border border-urgent/40 px-3 py-2 text-sm font-semibold text-urgent"
            >
              Delete Demo Household
            </button>
          </div>
        )}
      </section>

      {/* Completed & Dismissed */}
      <DismissedHistory householdId={activeHouseholdId} />

      {/* Recycle Bin */}
      <RecycleBin householdId={activeHouseholdId} currentRole={currentRole} />

      {/* Account */}
      <section className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-bold">Account</h2>
        <div className="flex flex-col gap-2">
          <button
            onClick={() => setShareOpen(true)}
            className="rounded-lg border border-border px-3 py-2 text-sm font-semibold"
          >
            Share household access
          </button>
          <PasskeyManager />
          <button
            onClick={() => void supabase.auth.signOut()}
            className="rounded-lg border border-urgent/40 px-3 py-2 text-sm font-semibold text-urgent"
          >
            Sign out
          </button>
          <div className="mt-2 border-t border-urgent/20 pt-3">
            <button
              onClick={() => setDeleteAccountOpen(true)}
              className="w-full rounded-lg bg-urgent px-3 py-2 text-sm font-semibold text-urgent-foreground"
            >
              Delete Account
            </button>
          </div>
        </div>
      </section>

      <Dialog
        open={deleteAccountOpen}
        onOpenChange={(open) => {
          setDeleteAccountOpen(open);
          if (!open) {
            setDeleteConfirmEmail("");
            setDeleteStep("input");
          }
        }}
      >
        <DialogContent>
          {deleteStep === "input" ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-urgent">Delete your account?</DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2 text-left">
                    <p>This permanently deletes your account and cannot be undone.</p>
                    {currentRole === "owner" ? (
                      <p className="font-semibold text-urgent">
                        You own "{householdName ?? "this household"}" — deleting your account
                        deletes this entire household, including every record and document in it,
                        for everyone who has access.
                      </p>
                    ) : (
                      <p>
                        Your access to any shared household will be removed. Shared household
                        records are not affected.
                      </p>
                    )}
                    <p>Type your email address ({user?.email}) to confirm.</p>
                  </div>
                </DialogDescription>
              </DialogHeader>
              <input
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="your@email.com"
                value={deleteConfirmEmail}
                onChange={(e) => setDeleteConfirmEmail(e.target.value)}
                autoComplete="off"
              />
              <button
                onClick={handleProceedToConfirm}
                disabled={
                  deleteConfirmEmail.trim().toLowerCase() !==
                  (user?.email ?? "").trim().toLowerCase()
                }
                className="w-full rounded-lg bg-urgent px-3 py-2 text-sm font-semibold text-urgent-foreground disabled:opacity-40"
              >
                Delete My Account Forever
              </button>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="text-urgent">Are you really sure?</DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2 text-left">
                    <p className="font-semibold text-urgent">
                      This is the last step. There is no way to undo this once you continue.
                    </p>
                    {currentRole === "owner" && (
                      <p>
                        "{householdName ?? "This household"}" and everything in it will be gone
                        permanently for everyone with access.
                      </p>
                    )}
                  </div>
                </DialogDescription>
              </DialogHeader>
              <div className="flex gap-2">
                <button
                  onClick={() => setDeleteStep("input")}
                  disabled={deletingAccount}
                  className="flex-1 rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:opacity-40"
                >
                  Go back
                </button>
                <button
                  onClick={handleDeleteAccount}
                  disabled={deletingAccount}
                  className="flex-1 rounded-lg bg-urgent px-3 py-2 text-sm font-semibold text-urgent-foreground disabled:opacity-40"
                >
                  {deletingAccount ? "Deleting…" : "Yes, permanently delete"}
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* About */}
      <section className="rounded-2xl border border-border bg-card p-4 text-sm">
        <h2 className="mb-2 text-sm font-bold">About</h2>
        <p className="font-semibold">FamilyHub SG</p>
        <p className="mt-2 text-xs text-muted-foreground">Version 1.0.0</p>
        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-border/60 pt-3 text-xs">
          <a href="/#onboarding" className="font-semibold text-primary underline">
            Quick Start Guide
          </a>
          <a href="/privacy" className="font-semibold text-primary underline">
            Privacy Policy
          </a>
          <a href="/terms" className="font-semibold text-primary underline">
            Terms of Service
          </a>
          <a href="mailto:support@familyhubsg.com" className="font-semibold text-primary underline">
            Contact Us
          </a>
        </div>
      </section>
    </div>
  );
}

// ── Planned Events ─────────────────────────────────────────────────────────────

function PlannedEvents({
  householdId,
  currency,
}: {
  householdId: string | null;
  currency: string;
}) {
  const qc = useQueryClient();
  const [label, setLabel] = useState("");
  const [year, setYear] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [type, setType] = useState<"inflow" | "outflow">("outflow");
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const { data: events = [] } = useQuery({
    queryKey: ["planned_events", householdId],
    enabled: !!householdId,
    queryFn: async () => {
      if (!householdId) return [];
      const { data } = await supabase
        .from("planned_cashflow_events" as any)
        .select("*")
        .eq("household_id", householdId)
        .order("year", { ascending: true });
      return (data ?? []) as PlannedEvent[];
    },
  });

  async function addEvent() {
    if (!householdId || !label || !year || !amount) return;
    setAdding(true);
    const { error } = await supabase.from("planned_cashflow_events" as any).insert({
      household_id: householdId,
      label,
      year: parseInt(year),
      amount: parseFloat(amount),
      type,
    });
    setAdding(false);
    if (error) {
      toast.error("Could not save event.");
      return;
    }
    setLabel("");
    setYear("");
    setAmount("");
    setType("outflow");
    qc.invalidateQueries({ queryKey: ["planned_events", householdId] });
    qc.invalidateQueries({ queryKey: ["planned_events_chart", householdId] });
    toast.success("Event added");
  }

  // Saves changes to an existing event. Returns true when it worked, so the row can close.
  // A blocked update (no permission) changes zero rows without an error, so that is checked too,
  // the same way deleteEvent below does it.
  async function updateEvent(
    id: string,
    values: { label: string; year: number; amount: number; type: "inflow" | "outflow" },
  ): Promise<boolean> {
    const { data, error } = await supabase
      .from("planned_cashflow_events" as any)
      .update(values)
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) {
      toast.error("Could not save changes.");
      return false;
    }
    if (!data) {
      toast.error("Nothing was changed — you may not have permission to edit this.");
      return false;
    }
    qc.invalidateQueries({ queryKey: ["planned_events", householdId] });
    qc.invalidateQueries({ queryKey: ["planned_events_chart", householdId] });
    toast.success("Event updated");
    return true;
  }

  async function deleteEvent(id: string) {
    const { data, error } = await supabase
      .from("planned_cashflow_events" as any)
      .delete()
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) {
      toast.error(error.message);
      return;
    }
    if (!data) {
      toast.error("Nothing was deleted — you may not have permission to remove this.");
      return;
    }
    qc.invalidateQueries({ queryKey: ["planned_events", householdId] });
    qc.invalidateQueries({ queryKey: ["planned_events_chart", householdId] });
  }

  const currentYear = new Date().getFullYear();

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="mb-1 text-sm font-bold">Planned Events</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        One-off future amounts: renovations, education fees, inheritances.
      </p>
      <div className="space-y-2 rounded-xl bg-background/50 p-3">
        <input
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm"
          placeholder="Label, e.g. University fees, Home renovation"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <div className="grid grid-cols-3 gap-2">
          <input
            type="number"
            min={currentYear}
            max="2100"
            className="rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm"
            placeholder="Year"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
          <input
            type="number"
            min="0"
            className="rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm"
            placeholder={`Amount (${currency})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <NativeSelect
            className="h-auto rounded-lg py-2"
            value={type}
            onChange={(e) => setType(e.target.value as "inflow" | "outflow")}
          >
            <option value="outflow">Outflow</option>
            <option value="inflow">Inflow</option>
          </NativeSelect>
        </div>
        <button
          className="w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          onClick={addEvent}
          disabled={adding || !label || !year || !amount}
        >
          {adding ? "Adding…" : "Add event"}
        </button>
      </div>
      {events.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {events.map((e) => {
            if (editingId === e.id) {
              return (
                <PlannedEventEditRow
                  key={e.id}
                  event={e}
                  currency={currency}
                  onCancel={() => setEditingId(null)}
                  onSave={async (values) => {
                    const ok = await updateEvent(e.id, values);
                    if (ok) setEditingId(null);
                  }}
                />
              );
            }
            const typeColor = e.type === "inflow" ? "text-settled" : "text-urgent";
            const typeSign = e.type === "inflow" ? "+" : "-";
            return (
              <li key={e.id} className="flex items-center gap-3 py-2 text-sm">
                <div className="flex-1 min-w-0">
                  <span className="font-medium truncate">{e.label}</span>
                  <span className="ml-2 text-xs text-muted-foreground">{e.year}</span>
                </div>
                <span className={`shrink-0 font-semibold ${typeColor}`}>
                  {typeSign}
                  {currency} {Number(e.amount).toLocaleString()}
                </span>
                <button
                  onClick={() => setEditingId(e.id)}
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label="Edit"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  onClick={() => deleteEvent(e.id)}
                  className="shrink-0 text-urgent opacity-70 hover:opacity-100"
                  aria-label="Delete"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {events.length === 0 && (
        <p className="mt-3 text-center text-xs text-muted-foreground">No planned events yet.</p>
      )}
    </section>
  );
}

// ── Completed & Dismissed ─────────────────────────────────────────────────────

function DismissedHistory({ householdId }: { householdId: string | null }) {
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(false);

  const { data: history = [] } = useQuery({
    queryKey: ["dismissed-dashboard", householdId],
    enabled: !!householdId,
    queryFn: async () => {
      if (!householdId) return [];
      const { data } = await (supabase as any)
        .from("dismissed_dashboard_items")
        .select("*")
        .eq("household_id", householdId)
        .eq("permanently_deleted", false)
        .order("dismissed_at", { ascending: false });
      return data ?? [];
    },
  });

  async function restoreItem(id: string) {
    await (supabase as any).from("dismissed_dashboard_items").delete().eq("id", id);
    await qc.invalidateQueries({ queryKey: ["dismissed-dashboard", householdId] });
    await qc.invalidateQueries({ queryKey: ["alert-count", householdId] });
    await qc.invalidateQueries({ queryKey: ["alert-count-extras", householdId] }); // alert-count no longer exists as a query - this is the key that actually needs invalidating now
    toast.success("Restored to the Home dashboard.");
  }

  async function permanentlyDeleteItem(item: any) {
    // Manually-created ONE-OFF reminders only exist because the user made them —
    // once permanently deleted, the reminder itself should be gone too (it will
    // never regenerate on its own). Recurring/computed alerts (insurance renewal,
    // loan reprice, etc.) are derived from a real ongoing record, so only the
    // suppression flag is set — the underlying record and its future occurrences
    // must stay untouched.
    //
    // Bug fix (Sep 26 2026, added alongside recurring reminders): a RECURRING
    // reminder must be treated the same as a computed alert here, not like a
    // one-off — this dismiss entry only represents the one occurrence the user
    // dismissed from the dashboard; the reminder row is still live and due to
    // advance to its next date the next time it's marked done on its record
    // page. Deleting it outright would have silently wiped out every future
    // occurrence of the series, not just this one. One extra lookup to check
    // before deciding.
    if (item.source_type === "reminder" && item.reminder_id) {
      const { data: reminderRow, error: reminderLookupError } = await (supabase as any)
        .from("reminders")
        .select("recurrence")
        .eq("id", item.reminder_id)
        .maybeSingle();
      if (reminderLookupError) {
        toast.error("Could not check the reminder.");
        return;
      }
      if (reminderRow && !reminderRow.recurrence) {
        const { error: reminderError } = await (supabase as any)
          .from("reminders")
          .delete()
          .eq("id", item.reminder_id);
        if (reminderError) {
          toast.error("Could not delete the reminder.");
          return;
        }
      }
    }
    const { data, error } = await (supabase as any)
      .from("dismissed_dashboard_items")
      .update({ permanently_deleted: true })
      .eq("id", item.id)
      .select("id")
      .maybeSingle();
    if (error) {
      toast.error("Could not delete item.");
      return;
    }
    if (!data) {
      toast.error("Nothing was deleted — you may not have permission to do this.");
      return;
    }
    await qc.invalidateQueries({ queryKey: ["dismissed-dashboard", householdId] });
    await qc.invalidateQueries({ queryKey: ["alert-count", householdId] });
    await qc.invalidateQueries({ queryKey: ["alert-count-extras", householdId] }); // alert-count no longer exists as a query - this is the key that actually needs invalidating now
    await qc.invalidateQueries({ queryKey: ["reminders-dashboard"] });
    toast.success("Removed permanently.");
  }

  async function clearAll() {
    if (!householdId) return;
    if (
      !confirm(
        "Clear all completed items? This cannot be undone and nothing will return to the Home dashboard.",
      )
    )
      return;

    // Same rule as single-item delete: manually-created ONE-OFF reminders must be
    // deleted outright, not just suppressed, or they'd keep hanging around
    // (Restore would bring back a dead one-off with nothing left to advance it).
    // RECURRING reminders must NOT be bulk-deleted here (bug fix, Sep 26 2026,
    // alongside single-item delete above) — that would wipe out every future
    // occurrence of a series just because one past occurrence was cleared from
    // this list, so they're looked up and excluded first.
    const reminderIds = history
      .filter((h: any) => h.source_type === "reminder" && h.reminder_id)
      .map((h: any) => h.reminder_id);
    if (reminderIds.length > 0) {
      const { data: reminderRows, error: reminderLookupError } = await (supabase as any)
        .from("reminders")
        .select("id, recurrence")
        .in("id", reminderIds);
      if (reminderLookupError) {
        toast.error("Could not check reminders.");
        return;
      }
      const oneOffReminderIds = (reminderRows ?? [])
        .filter((r: any) => !r.recurrence)
        .map((r: any) => r.id);
      if (oneOffReminderIds.length > 0) {
        const { error: reminderError } = await (supabase as any)
          .from("reminders")
          .delete()
          .in("id", oneOffReminderIds);
        if (reminderError) {
          toast.error("Could not delete some reminders.");
          return;
        }
      }
    }

    const { error } = await (supabase as any)
      .from("dismissed_dashboard_items")
      .update({ permanently_deleted: true })
      .eq("household_id", householdId)
      .eq("permanently_deleted", false);
    if (error) {
      toast.error("Could not clear items.");
      return;
    }
    await qc.invalidateQueries({ queryKey: ["dismissed-dashboard", householdId] });
    await qc.invalidateQueries({ queryKey: ["reminders-dashboard"] });
    await qc.invalidateQueries({ queryKey: ["alert-count", householdId] });
    await qc.invalidateQueries({ queryKey: ["alert-count-extras", householdId] }); // alert-count no longer exists as a query - this is the key that actually needs invalidating now
    toast.success("All completed items cleared.");
  }

  const historyCount = history.length;

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold flex items-center gap-1.5">
          <SectionIcon name="reminders" /> Completed & Dismissed
        </h2>
        <button
          onPointerDown={() => setExpanded((v) => !v)}
          className="flex items-center gap-1 text-xs font-semibold text-primary"
        >
          {expanded ? "Hide" : `Show (${historyCount})`}
          <span className={`transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}>
            ▾
          </span>
        </button>
      </div>
      {expanded && (
        <div className="mt-3">
          {historyCount === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Nothing here yet.</p>
          ) : (
            <>
              <ul className="divide-y divide-border">
                {history.map((item: any) => {
                  const dismissedAtDate = item.dismissed_at ? new Date(item.dismissed_at) : null;
                  const dismissedOn =
                    dismissedAtDate && !isNaN(dismissedAtDate.getTime())
                      ? dismissedAtDate.toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })
                      : "recently";
                  return (
                    <li key={item.id} className="flex items-start justify-between gap-2 py-2.5">
                      <div className="flex-1 min-w-0">
                        <p className="truncate text-sm font-medium">{item.label}</p>
                        <p className="text-xs text-muted-foreground">Done {dismissedOn}</p>
                      </div>
                      <div className="flex shrink-0 gap-1.5 pt-0.5">
                        <button
                          onPointerDown={() => restoreItem(item.id)}
                          className="rounded px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10"
                        >
                          Restore
                        </button>
                        <button
                          onPointerDown={() => permanentlyDeleteItem(item)}
                          className="rounded px-2 py-1 text-xs font-semibold text-urgent hover:bg-urgent/10"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <button
                onPointerDown={clearAll}
                className="mt-4 w-full rounded-lg border border-urgent/40 px-3 py-2 text-sm font-semibold text-urgent"
              >
                Clear all (permanent)
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

// ── Recycle Bin ────────────────────────────────────────────────────────────
// Every delete across the 8 tables behind useDeleteMutation (Properties,
// Loans, Insurance, Investments, Savings, Other Assets, Health, Credit
// Cards), plus Inventory items/folders, Members, and single Documents,
// snapshots the row here first (see src/lib/mutations.ts) before actually
// deleting it. Restoring re-inserts the exact snapshot — same id, same
// fields — back into its original table, plus any reminders that were
// attached (also snapshotted, in related_reminders). Documents and
// inventory photos are handled the same way: never actually removed from
// storage while something sits in the trash, so they just reappear once
// restored — actual storage cleanup only happens on permanent delete (see
// purgeTrashRowStorage in mutations.ts). Deleting an Inventory folder
// snapshots the folder, its subfolders, and every item inside as one
// group sharing a batch_id, so it shows as one entry here and restores
// all together, folders-before-children so no foreign key is left
// dangling. Does NOT cover account/household deletion (a separate, much
// bigger cascade — see the daily R2 snapshot backup for that scenario
// instead). Auto-expires after 30 days via the Cloudflare Cron job that
// also fetches FX rates.
// Known limitation, stated plainly in the confirm dialog at delete-time
// too: restoring a deleted Member brings the person back, but does NOT
// re-link their old records to them — that link was already cleared to
// null the moment they were deleted, and isn't captured anywhere to
// restore. Restoring only undoes the member row itself.

const RECYCLE_BIN_EXTRA_LABELS: Record<string, string> = {
  inventory_items: "Inventory item",
  inventory_folders: "Inventory folder",
  members: "Household member",
  record_documents: "Document",
};

function recordLabel(row: Record<string, any>): string {
  return row.name || row.bank || row.institution || row.provider || row.label || "Untitled record";
}

function trashCategoryLabel(tableName: string): string {
  return recordConfigs[tableName]?.label ?? RECYCLE_BIN_EXTRA_LABELS[tableName] ?? tableName;
}

function trashDeletedOn(deletedAt: string | null | undefined): string {
  const d = deletedAt ? new Date(deletedAt) : null;
  return d && !isNaN(d.getTime())
    ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "recently";
}

// One row in the trash list — either a single restorable entry, or a group
// of rows that were deleted together (an Inventory folder + everything that
// was inside it) and must be restored/purged together.
type TrashDisplayEntry =
  | { kind: "single"; item: any }
  | { kind: "batch"; batchId: string; items: any[] };

function RecycleBin({
  householdId,
  currentRole,
}: {
  householdId: string | null;
  currentRole: string | null | undefined;
}) {
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(false);

  const { data: trash = [] } = useQuery({
    queryKey: ["deleted-records", householdId],
    enabled: !!householdId,
    queryFn: async () => {
      if (!householdId) return [];
      const { data } = await (supabase as any)
        .from("deleted_records")
        .select("*")
        .eq("household_id", householdId)
        .order("deleted_at", { ascending: false });
      return data ?? [];
    },
  });

  const displayEntries: TrashDisplayEntry[] = (() => {
    const batches = new Map<string, any[]>();
    const entries: TrashDisplayEntry[] = [];
    for (const item of trash as any[]) {
      if (item.batch_id) {
        const list = batches.get(item.batch_id) ?? [];
        list.push(item);
        batches.set(item.batch_id, list);
      } else {
        entries.push({ kind: "single", item });
      }
    }
    for (const [batchId, items] of batches) {
      entries.push({ kind: "batch", batchId, items });
    }
    entries.sort((a, b) => {
      const aTime = a.kind === "single" ? a.item.deleted_at : a.items[0]?.deleted_at;
      const bTime = b.kind === "single" ? b.item.deleted_at : b.items[0]?.deleted_at;
      return new Date(bTime ?? 0).getTime() - new Date(aTime ?? 0).getTime();
    });
    return entries;
  })();

  async function invalidateForRestore(item: any) {
    const queryKey = recordConfigs[item.table_name]?.queryKey ?? item.table_name;
    await qc.invalidateQueries({ queryKey: ["deleted-records", householdId] });
    await qc.invalidateQueries({ queryKey: [queryKey] });
    await qc.invalidateQueries({ queryKey: [item.table_name] });
    await qc.invalidateQueries({ queryKey: ["dashboard"] });
    if (item.table_name === "inventory_items" || item.table_name === "inventory_folders") {
      await qc.invalidateQueries({ queryKey: ["folders"] });
      await qc.invalidateQueries({ queryKey: ["inventory_items"] });
    }
    if (item.table_name === "members") {
      await qc.invalidateQueries({ queryKey: ["members"] });
      await qc.invalidateQueries({ queryKey: ["members-manage", householdId] });
    }
    if (item.table_name === "record_documents") {
      await qc.invalidateQueries({ queryKey: ["docs", item.entity_type, item.record_id] });
    }
  }

  async function restoreItem(item: any) {
    const err = await restoreTrashRow(item);
    if (err) {
      toast.error(`Could not restore — ${err}`);
      return;
    }
    await (supabase as any).from("deleted_records").delete().eq("id", item.id);
    await invalidateForRestore(item);
    toast.success(`Restored: ${recordLabel(item.record_data)}`);
  }

  async function permanentlyDeleteItem(item: any) {
    await purgeTrashRowStorage(item);
    await (supabase as any).from("deleted_records").delete().eq("id", item.id);
    await qc.invalidateQueries({ queryKey: ["deleted-records", householdId] });
    toast.success("Removed permanently.");
  }

  async function restoreBatch(items: any[], batchId: string) {
    // Folders must go back before their children can safely reference them
    // (subfolder.parent_id / item.folder_id would otherwise point at
    // nothing). Restore in passes: whichever folders' parents are either
    // outside this batch or already restored go first, repeated until every
    // folder is placed — this handles any nesting depth, not just one level.
    const folderItems = items.filter((i) => i.table_name === "inventory_folders");
    const nonFolderItems = items.filter((i) => i.table_name !== "inventory_folders");
    let remaining = [...folderItems];
    const restoredIds = new Set<string>();
    while (remaining.length > 0) {
      const placeable = remaining.filter((f) => {
        const parentId = f.record_data?.parent_id;
        return (
          !parentId ||
          restoredIds.has(parentId) ||
          !folderItems.some((o) => o.record_id === parentId)
        );
      });
      if (placeable.length === 0) {
        toast.error("Could not restore — the folder structure looks broken. Nothing was changed.");
        return;
      }
      for (const f of placeable) {
        const err = await restoreTrashRow(f);
        if (err) {
          toast.error(
            `Could not restore "${recordLabel(f.record_data)}" — ${err}. Anything already restored stays restored — remove its now-duplicate trash entry manually if needed.`,
          );
          return;
        }
        restoredIds.add(f.record_id);
      }
      remaining = remaining.filter((f) => !restoredIds.has(f.record_id));
    }
    for (const it of nonFolderItems) {
      const err = await restoreTrashRow(it);
      if (err) {
        toast.error(
          `Could not restore an item — ${err}. Anything already restored stays restored — remove its now-duplicate trash entry manually if needed.`,
        );
        return;
      }
    }
    await (supabase as any).from("deleted_records").delete().eq("batch_id", batchId);
    await qc.invalidateQueries({ queryKey: ["deleted-records", householdId] });
    await qc.invalidateQueries({ queryKey: ["folders"] });
    await qc.invalidateQueries({ queryKey: ["inventory_items"] });
    toast.success("Restored the whole folder.");
  }

  async function permanentlyDeleteBatch(items: any[], batchId: string) {
    for (const it of items) {
      await purgeTrashRowStorage(it);
    }
    await (supabase as any).from("deleted_records").delete().eq("batch_id", batchId);
    await qc.invalidateQueries({ queryKey: ["deleted-records", householdId] });
    toast.success("Removed permanently.");
  }

  async function clearAll() {
    if (!householdId) return;
    if (!confirm("Permanently empty the Recycle Bin? Nothing in it can be restored after this."))
      return;
    for (const item of trash as any[]) {
      await purgeTrashRowStorage(item);
    }
    const { error } = await (supabase as any)
      .from("deleted_records")
      .delete()
      .eq("household_id", householdId);
    if (error) {
      toast.error("Could not empty the Recycle Bin.");
      return;
    }
    await qc.invalidateQueries({ queryKey: ["deleted-records", householdId] });
    toast.success("Recycle Bin emptied.");
  }

  const trashCount = displayEntries.length;
  const isOwner = currentRole === "owner";

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold flex items-center gap-1.5">
          <span>🗑️</span> Recycle Bin
        </h2>
        <button
          onPointerDown={() => setExpanded((v) => !v)}
          className="flex items-center gap-1 text-xs font-semibold text-primary"
        >
          {expanded ? "Hide" : `Show (${trashCount})`}
          <span className={`transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}>
            ▾
          </span>
        </button>
      </div>
      {expanded && (
        <div className="mt-3">
          <p className="mb-3 flex items-start gap-1.5 text-xs text-muted-foreground">
            <span>
              Deleted entries are kept for 30 days, then removed for good. Restoring brings back
              their files and reminders.
            </span>
            <InfoTip label="More about the Recycle Bin">
              Covers financial records, Inventory, Members and single documents, not account
              deletion. Restoring a Member does not re-link their old records to them.
            </InfoTip>
          </p>
          {trashCount === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Nothing in the Recycle Bin.
            </p>
          ) : (
            <>
              <ul className="divide-y divide-border">
                {displayEntries.map((entry) => {
                  if (entry.kind === "single") {
                    const item = entry.item;
                    const isMember = item.table_name === "members";
                    const canActOnThis = !isMember || isOwner;
                    return (
                      <li key={item.id} className="flex items-start justify-between gap-2 py-2.5">
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-sm font-medium">
                            {recordLabel(item.record_data)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {trashCategoryLabel(item.table_name)} · Deleted{" "}
                            {trashDeletedOn(item.deleted_at)}
                          </p>
                          {isMember && !isOwner && (
                            <p className="text-xs text-muted-foreground">
                              Only the household owner can restore a deleted member.
                            </p>
                          )}
                        </div>
                        {canActOnThis && (
                          <div className="flex shrink-0 gap-1.5 pt-0.5">
                            <button
                              onPointerDown={() => restoreItem(item)}
                              className="rounded px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10"
                            >
                              Restore
                            </button>
                            <button
                              onPointerDown={() => permanentlyDeleteItem(item)}
                              className="rounded px-2 py-1 text-xs font-semibold text-urgent hover:bg-urgent/10"
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  }
                  // Grouped folder-delete batch.
                  const folderItems = entry.items.filter(
                    (i) => i.table_name === "inventory_folders",
                  );
                  const itemItems = entry.items.filter((i) => i.table_name === "inventory_items");
                  const rootFolder =
                    folderItems.find(
                      (f) => !folderItems.some((o) => o.record_id === f.record_data?.parent_id),
                    ) ?? folderItems[0];
                  const subfolderCount = Math.max(folderItems.length - 1, 0);
                  const parts = [`${itemItems.length} item(s)`];
                  if (subfolderCount > 0) parts.push(`${subfolderCount} subfolder(s)`);
                  return (
                    <li
                      key={entry.batchId}
                      className="flex items-start justify-between gap-2 py-2.5"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="truncate text-sm font-medium">
                          {rootFolder ? recordLabel(rootFolder.record_data) : "Deleted folder"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Inventory folder · {parts.join(", ")} · Deleted{" "}
                          {trashDeletedOn(entry.items[0]?.deleted_at)}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1.5 pt-0.5">
                        <button
                          onPointerDown={() => restoreBatch(entry.items, entry.batchId)}
                          className="rounded px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10"
                        >
                          Restore all
                        </button>
                        <button
                          onPointerDown={() => permanentlyDeleteBatch(entry.items, entry.batchId)}
                          className="rounded px-2 py-1 text-xs font-semibold text-urgent hover:bg-urgent/10"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <button
                onPointerDown={clearAll}
                className="mt-4 w-full rounded-lg border border-urgent/40 px-3 py-2 text-sm font-semibold text-urgent"
              >
                Empty Recycle Bin (permanent)
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
