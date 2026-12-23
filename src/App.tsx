import { learnedFields, toJsonl, type Catalog, type DetailsRequest, goalText, mask, ModelError, nameText, NEW_VIEW, parseRequest, providerBase, reasonText, STATUS_TEXT, testModel, DEFAULT_MODELS, type ActionSummary, type Goal, type ModelConfig, type OperationRecord, type ProviderId, type RunRecord, type RunView, type Status } from "@b-agent/core";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { BackHandler, KeyboardAvoidingView, Share, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, Keyboard, type ScrollViewInstance, type TextInputProps } from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { AgentWebView, native, type AgentWebViewRef } from "../modules/agent-webview";
import { createRun, hideScreen, interrupted, openJournal, runTask, safeFetch, selfTest, vault } from "./platform";
import { HARNESS } from "./harness.generated";
import { isSecure, readAddress, type Address } from "./sites";
import { openRequest } from "./open";
import { READER } from "./reader.generated";
import { endRun, interruptedTitle, type Interrupted } from "./resume";
import type { Settings } from "./vault";

type Screen = "browser" | "model" | "details" | "history";
const C = { bg: "#2a2a2e", card: "#3a3a40", line: "#4b4b53", text: "#f4f4f5", dim: "#b4b4bd", agent: "#a9a1ff", private: "#1f6b45", warn: "#f0c674", err: "#ffb4a9" };

/** Keeps private values out of screenshots, recordings and the recent-apps view while `on`. */
function usePrivateScreen(on: boolean): void { useEffect(() => (on ? hideScreen() : undefined), [on]); }
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [storage, setStorage] = useState<"ok" | "lost" | "failed">("ok");
  const [screen, setScreen] = useState<Screen>("browser");
  const web = useRef<AgentWebViewRef>(null);
  const [problem] = useState(() => (!selfTest() ? "The safety self-test failed on this phone, so agent mode is off. You can still browse." : !native.isSupported() ? "This phone's Android System WebView does not support safe agent mode. Update it in the Play Store. You can still browse." : ""));
  const load = useCallback((): void => { vault.load().then((r) => { setSettings(r.settings); setStorage(r.lost ? "lost" : "ok"); }, () => setStorage("failed")); }, []);
  useEffect(() => { load(); void native.hardenWindow(); }, [load]);
  usePrivateScreen(screen === "details" || screen === "model");
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { if (screen === "browser") return false; setScreen("browser"); return true; });
    return () => sub.remove();
  }, [screen]);
  const save = async (s: Settings): Promise<void> => { await vault.save(s); setSettings(s); };
  if (!settings) return storage !== "failed" ? null : <SafeAreaProvider><StatusBar style="light" /><SafeAreaView style={[s.fill, { backgroundColor: C.bg }]}><View style={s.page}>
    <T bold>Saved data could not be opened</T><T>Nothing was deleted. Try again first. If it keeps failing, you can delete the saved model key and details. History stays.</T>
    <Row><Button primary label="Try again" onPress={load} /><Button label="Delete saved data" onPress={() => void vault.reset().then(load, load)} /></Row>
  </View></SafeAreaView></SafeAreaProvider>;
  return (
    <SafeAreaProvider>
      <StatusBar style={screen === "browser" ? "dark" : "light"} />
      <SafeAreaView style={[s.fill, { backgroundColor: screen === "browser" ? "#fafaf9" : C.bg }]}>
        {/* The browser stays mounted, so opening settings does not lose the page. */}
        <View style={screen === "browser" ? s.fill : s.gone}><Browser save={save} web={web} settings={settings} problem={problem} lost={storage === "lost"} go={setScreen} /></View>
        {screen !== "browser" && <AboveKeyboard><ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
          <Button label="Back" onPress={() => setScreen("browser")} />
          {screen === "model" ? <ModelScreen settings={settings} save={save} done={() => setScreen("browser")} /> : screen === "details" ? <Details settings={settings} save={save} /> : <History clearSites={async () => { await web.current?.clearData(); await save({ ...settings, sites: [] }); await web.current?.reload(); }} />}
        </ScrollView></AboveKeyboard>}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** The view measures from its parent, which starts below the status bar. Without the offset the keyboard covers the last row. */
function AboveKeyboard({ children }: { children: ReactNode }) {
  return <KeyboardAvoidingView style={s.fill} behavior="padding" keyboardVerticalOffset={useSafeAreaInsets().top}>{children}</KeyboardAvoidingView>;
}

function Button({ label, onPress, primary = false, disabled = false }: { label: string; onPress(): void; primary?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, primary && s.primary, (pressed || disabled) && { opacity: 0.6 }]}><Text style={[s.buttonText, primary && { color: "#111" }]}>{label}</Text></Pressable>;
}
const T = ({ children, dim, bold, err }: { children: ReactNode; dim?: boolean; bold?: boolean; err?: boolean }) => <Text style={[s.text, dim && { color: C.dim }, bold && { fontWeight: "600" }, err && { color: C.err }]} {...(err ? { accessibilityRole: "alert" as const } : {})}>{children}</Text>;
const Card = ({ children, tone }: { children: ReactNode; tone?: "ask" | "warn" }) => <View style={[s.card, tone && { borderColor: tone === "ask" ? C.agent : C.warn }]}>{children}</View>;
const Row = ({ children }: { children: ReactNode }) => <View style={s.row}>{children}</View>;
const Field = ({ label, ...p }: TextInputProps & { label: string }) => <View style={{ gap: 4 }}><T dim>{label}</T><TextInput testID={`field-${label}`} accessibilityLabel={label} placeholderTextColor={C.dim} autoCapitalize="none" autoCorrect={false} style={s.input} {...p} /></View>;

const EXAMPLES = ["Open cag.gov.in", "Find the latest audit report", "Buy a USB cable under 500"];

/** What to do on the page, in one line, so that the page keeps most of the screen. */
const TURN: Partial<Record<Status, string>> = {
  NEEDS_LOGIN: "Sign in on the page.", NEEDS_OTP: "Enter the code on the page. You can switch to your messages and come back.",
  NEEDS_CAPTCHA: "Complete the check on the page.", NEEDS_DETAILS: "Choose or correct what is missing on the page.",
};

function Browser({ save, web, settings, problem, lost, go }: { save(s: Settings): Promise<void>; web: RefObject<AgentWebViewRef | null>; settings: Settings; problem: string; lost: boolean; go(s: Screen): void }) {
  const abort = useRef<AbortController | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const [address, setAddress] = useState("");
  const [url, setUrl] = useState("");
  const [open, setOpen] = useState(true);
  const [text, setText] = useState("");
  const [plan, setPlan] = useState<{ text: string; goals: readonly Goal[]; questions: readonly string[]; secrets: number; kept: readonly string[] } | null>(null);
  const [view, setView] = useState<RunView | null>(null);
  const [approved, setApproved] = useState<string[] | null>(null);
  const [err, setErr] = useState("");
  /** An address that needs the user's permission before it opens. */
  const [unsafe, setUnsafe] = useState<Address | null>(null);
  const sites = useMemo(() => [...settings.sites, ...(HARNESS ? [HARNESS.origin] : [])], [settings.sites]);
  const ready = (u: string): boolean => { const a = readAddress(u, sites); return a !== null && a.ask === null; };
  const busy = view !== null && view.result === null;
  const ask = view?.ask;
  // The page must be visible and large enough to press when it is the user's turn.
  const userTurn = ask?.kind === "press" || ask?.kind === "takeOver";
  const [cut, setCut] = useState<Interrupted | null>(null);
  const [returning, setReturning] = useState(false);
  /** The task and its site, while it runs. */
  const task = useRef<{ runId: string; origins: readonly string[] } | null>(null);
  const shown = useRef({ url: "", loading: true });
  // Signing in can pass through another site. The user is in control then, and nothing is read until they resume.
  const signingIn = ask?.kind === "takeOver" && ask.reason !== "NEEDS_DETAILS" && !returning;
  usePrivateScreen(ask?.kind === "details");
  useEffect(() => { void interrupted().then(setCut, () => undefined); }, []);

  useEffect(() => () => abort.current?.abort(), []);
  const visit = (raw: string): void => {
    const a = readAddress(raw, sites);
    setUnsafe(null);
    if (!a) { setErr("Enter a website address, for example example.com."); return; }
    setErr("");
    if (a.ask) { setUnsafe(a); setOpen(true); Keyboard.dismiss(); } else void web.current?.load(a.url);
  };
  const allowSite = async (a: Address): Promise<void> => {
    setUnsafe(null);
    try { await save({ ...settings, sites: [...settings.sites.filter((x) => x !== a.ask), a.ask!].slice(-20) }); }
    catch { setErr("The permission could not be saved. Try again."); return; }
    // The browser view gets the new permission with the next drawing.
    await wait(200);
    void web.current?.load(a.url);
  };
  // The keyboard changes the height after new text was added, so both cases scroll to the newest card.
  // A form and a result are read from their first line, so these two set their own position.
  const follow = useRef(true);
  follow.current = ask?.kind !== "details" && !view?.result;
  const toEnd = (): void => {
    const go = (): void => { if (follow.current) scroll.current?.scrollToEnd({ animated: false }); };
    // Android can still be changing the height of the list, so do it once more afterwards.
    go(); setTimeout(go, 250);
  };
  const toResult = (y: number): void => {
    const go = (): void => { if (shownResult.current) scroll.current?.scrollTo({ y, animated: false }); };
    go(); setTimeout(go, 250);
  };
  const shownResult = useRef(false);
  shownResult.current = Boolean(view?.result);
  const send = (): void => {
    if (!text.trim() || busy) return;
    Keyboard.dismiss();
    const site = openRequest(text);
    if (site?.address === null) { setErr("Which address? Include its ending, for example amazon.in."); return; }
    if (site) {
      if (!readAddress(site.address, sites)) { setErr("This address cannot be opened."); return; }
      // A task must not start on the page that is about to be replaced.
      setUrl(""); visit(site.address);
      if (!site.rest) { setPlan(null); setView(null); setText(""); return; }
    }
    const p = parseRequest(site ? site.rest : text);
    setErr(""); setView(null); setText("");
    setPlan({ text: p.text, goals: p.goals, questions: p.questions, secrets: p.secretsRemoved, kept: p.kept });
  };
  const start = async (): Promise<void> => {
    if (!plan || !ready(url)) { setErr("Open a website first."); return; }
    if (!HARNESS && !settings.model) { setErr("Set up a model first."); return; }
    const u = new URL(url);
    // Hides Start at once, so a second tap cannot start a second task.
    setView(NEW_VIEW);
    try { await drive(await createRun({ origin: u.origin, startUrl: u.origin + u.pathname, goals: plan.goals, settings }), false); }
    catch { setView(null); setErr("The task could not start."); }
  };
  const drive = async (run: RunRecord, resumed: boolean): Promise<void> => {
    abort.current = new AbortController();
    task.current = { runId: run.runId, origins: run.origins };
    setErr(""); setApproved([...run.origins]); setView(NEW_VIEW);
    void vault.setPlace(run.runId, shown.current.url).catch(() => undefined);
    try {
      await runTask(run, { resumed, settings, saveDetails: (details) => save({ ...settings, details }), view: () => web.current, signal: abort.current.signal, change: (f) => setView((v) => (v ? f(v) : v)) });
    } catch { setView(null); setErr("The task could not start."); } finally { setApproved(null); task.current = null; }
  };
  const carryOn = async (i: Interrupted): Promise<void> => {
    if (!HARNESS && !settings.model) { setErr("Set up a model first."); return; }
    const origin = i.run.origins[0]!;
    setErr(""); setReturning(true);
    shown.current = { url: "", loading: true };
    await web.current?.load(await vault.place(i.run.runId) ?? i.run.startUrl);
    const until = Date.now() + 30_000;
    const there = (): boolean => !shown.current.loading && shown.current.url.startsWith(`${origin}/`);
    while (!there() && Date.now() < until) await wait(200);
    setReturning(false);
    if (!there()) { setErr("The site did not open. Check the connection and try again."); return; }
    setCut(null); setPlan({ text: interruptedTitle(i), goals: i.run.goals, questions: [], secrets: 0, kept: [] });
    await drive(i.run, true);
  };
  /** Gives the page back to the assistant. The site rule is active again before the assistant reads anything. */
  const giveBack = async (answer: (ok: boolean) => void): Promise<void> => {
    const home = task.current?.origins[0] ?? "";
    if (!shown.current.url.startsWith(`${home}/`)) { setErr(`Go back to ${new URL(home).host} on the page first, then resume.`); return; }
    setErr(""); setReturning(true);
    await wait(150);
    answer(true); setReturning(false);
  };

  return <AboveKeyboard>
    <View style={s.bar}>
      <Pressable accessibilityRole="button" accessibilityLabel="Page back" onPress={() => void web.current?.back()} style={s.barButton}><Text style={s.barText}>‹</Text></Pressable>
      <TextInput accessibilityLabel="Address" style={s.address} value={address} onChangeText={setAddress} onSubmitEditing={() => visit(address)} editable={!busy} placeholder="Enter a website" placeholderTextColor="#666" autoCapitalize="none" autoCorrect={false} inputMode="url" returnKeyType="go" selectTextOnFocus />
      <Pressable accessibilityRole="button" accessibilityLabel="Reload" onPress={() => void web.current?.reload()} style={s.barButton}><Text style={s.barText}>↻</Text></Pressable>
      <View style={s.badge}><Text style={s.badgeText}>⛨ Hidden from AI</Text></View>
    </View>
    <View style={s.fill}>
      <AgentWebView ref={web} style={s.fill} script={READER} insecure={sites} approved={signingIn ? null : approved}
        onPage={(e) => { const u = e.nativeEvent.url; shown.current = { url: u, loading: e.nativeEvent.loading }; const t = task.current; if (t && !e.nativeEvent.loading && t.origins.some((o) => u.startsWith(`${o}/`))) void vault.setPlace(t.runId, u).catch(() => undefined); setUrl(u); setAddress(u === "about:blank" ? "" : u.replace(/^https:\/\//, "")); }}
        onBlocked={(e) => { setErr(`Blocked: ${e.nativeEvent.host || e.nativeEvent.scheme}. ${busy ? "You have not approved this site for the task." : "It is not secure. To open it anyway, type its full address at the top."}`); setOpen(true); }} />
      {(url === "" || url === "about:blank") && <View style={s.start}><Text style={s.startTitle}>Open a website</Text><Text style={s.startText}>Type an address at the top, for example cag.gov.in. Or ask below: “Open cag.gov.in”.</Text></View>}
    </View>
    <View style={[s.sheet, open && !userTurn && s.sheetOpen, userTurn && s.sheetTurn, ask?.kind === "takeOver" && s.sheetSmall]}>
      <View style={s.head}>
        <Pressable style={s.headTitle} accessibilityRole="button" accessibilityLabel={open ? "Collapse assistant" : "Expand assistant"} onPress={() => setOpen(!open)}><View style={s.pill}><View style={s.eye} /><View style={s.eye} /></View><T bold>M&amp;M</T></Pressable>
        {busy ? <Button label="Stop" onPress={() => abort.current?.abort()} /> : <Pressable accessibilityRole="button" accessibilityLabel={open ? "Collapse" : "Expand"} onPress={() => setOpen(!open)} style={s.barButton}><T>{open ? "⌄" : "⌃"}</T></Pressable>}
      </View>
      {!open && view && <View style={s.pad}><T dim>{STATUS_TEXT[view.status]}</T></View>}
      {/* Outside the scrolling part, so that a long result does not push it away. */}
      {open && !busy && <View style={s.pad}><Row><Button label="Details" onPress={() => go("details")} /><Button label="History" onPress={() => go("history")} /><Button label="Model" onPress={() => go("model")} /></Row></View>}
      {(open || userTurn) && <ScrollView ref={scroll} style={s.shrink} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" accessibilityLiveRegion="polite" onLayout={toEnd} onContentSizeChange={toEnd}>
        {problem !== "" && <Card tone="warn"><T>{problem}</T></Card>}
        {lost && !busy && <Card tone="warn"><T>Android removed the key of your saved details, so they could not be opened. Enter them again.</T></Card>}
        {cut && !busy && <Card tone="warn"><T bold>A task was cut off</T><T>{interruptedTitle(cut)}</T><T dim>{new URL(cut.run.startUrl).host} · Last step: {cut.lastStep}</T>
          {cut.uncertain.length > 0 && <T>The last action may have reached the site. I will check the site first and will not send it again.</T>}
          {cut.checkCart && <T>Look in your cart before you continue. The item may already be there.</T>}
          <Row><Button primary label={returning ? "Opening…" : "Continue task"} disabled={returning || problem !== ""} onPress={() => void carryOn(cut)} /><Button label="End task" disabled={returning} onPress={() => void openJournal().then((j) => endRun(j, cut.run.runId)).then(() => setCut(null))} /></Row></Card>}
        {unsafe && !busy && <Card tone="warn"><T bold>This site is not protected</T><T>{unsafe.ask}</T>
          <T>{isSecure(unsafe.url) ? "It is on a private network or uses an unusual port." : "It does not use https. Others on the same network can read and change what you see and send, also passwords."} Open it only if you know it.</T>
          <Row><Button primary label="Allow this site" onPress={() => void allowSite(unsafe)} /><Button label="Do not open" onPress={() => setUnsafe(null)} /></Row></Card>}
        {!plan && !cut && !unsafe && <T dim>Open a website, then say what to do. You press the final button.</T>}
        {plan && <View style={s.me}><T>{plan.text}</T></View>}
        {plan && plan.secrets > 0 && <Card tone="warn"><T>A password or code was removed from your request and not stored. Sign in on the site yourself.</T></Card>}
        {plan && plan.goals.length === 0 && <Card tone="ask"><T bold>I did not understand that.</T><T>I do tasks on websites. Tap an example to change it:</T><Row>{EXAMPLES.map((x) => <Button key={x} label={x} onPress={() => { setText(x); setPlan(null); }} />)}</Row></Card>}
        {plan && plan.goals.length > 0 && plan.questions.length > 0 && <Card tone="ask">{plan.questions.map((q) => <T key={q}>{q}</T>)}<T dim>Send the request again with this answer.</T></Card>}
        {plan && plan.questions.length === 0 && !view && <Card tone="ask"><T>I will do only this:</T>{url !== "" && url !== "about:blank" && !isSecure(url) && <T err>This site has no https. Others on the network can read what is sent.</T>}{url === "" && <T>Open a website first. Type its address at the top.</T>}{plan.goals.map((g) => <T key={g.goalId}>• {goalText(g)}</T>)}<T dim>The AI sees this text.{plan.kept.length > 0 ? ` Kept on this phone: ${plan.kept.map(nameText).join(", ")}.` : ""} If it still shows a name, remove the name and add it when I ask for details.</T><Row><Button primary label="Start" disabled={problem !== ""} onPress={() => void start()} /><Button label="Edit" onPress={() => { setText(plan.text); setPlan(null); }} /></Row></Card>}
        {err !== "" && <T err>{err}</T>}
        {view && !view.result && !userTurn && ask?.kind !== "details" && <Card>{view.steps.map((x, i) => <T key={i} dim={!(busy && i === view.steps.length - 1)}>{busy && i === view.steps.length - 1 ? "●" : "✓"} {STATUS_TEXT[x]}</T>)}</Card>}
        {view && view.notices.length > 0 && <Card tone="warn"><T>This page contains text that tries to instruct the AI. It was withheld.</T>{view.notices.slice(0, 3).map((n) => <T dim key={n}>“{n.slice(0, 200)}”</T>)}</Card>}
        {ask?.kind === "press" && <Action a={ask.action} title="Press the highlighted button yourself"><Button label="I pressed it" onPress={() => ask.answer("continue")} /><Button label="Do not do this" onPress={() => ask.answer("cancel")} /></Action>}
        {ask?.kind === "approve" && <Action a={ask.action} title="Approve this action?"><Button primary label="Approve" onPress={() => ask.answer(true)} /><Button label="Refuse" onPress={() => ask.answer(false)} /></Action>}
        {ask?.kind === "release" && <Card tone="ask"><T bold>Share saved details?</T><T>{new URL(ask.site).host} will receive your {ask.names.map(nameText).join(", ")}.</T><Row><Button primary label="Share" onPress={() => ask.answer(true)} /><Button label="Do not share" onPress={() => ask.answer(false)} /></Row></Card>}
        {ask?.kind === "details" && <View key={ask.request.fields.map((f) => f.name).join()} onLayout={(e) => scroll.current?.scrollTo({ y: e.nativeEvent.layout.y, animated: false })}><DetailsForm r={ask.request} answer={ask.answer} /></View>}
        {ask?.kind === "takeOver" && <Card tone="ask"><T>{TURN[ask.reason] ?? "Do this on the page."} I do not read what you type.</T><Button primary label="Resume" disabled={returning} onPress={() => void giveBack(ask.answer)} /></Card>}
        {view?.result && <View onLayout={(e) => toResult(e.nativeEvent.layout.y)}><Card {...(view.status === "DONE" ? {} : { tone: "warn" as const })}><T bold>{STATUS_TEXT[view.status]}</T>{view.result.goals.map((g) => { const o = view.result!.outcomes[g.goalId]; return <View key={g.goalId}><T>{goalText(g)}: {o ? reasonText(o.reason) : reasonText(view.reason) || "Not finished."}</T>{o?.evidence.map((e) => <T key={e}>{e}</T>)}</View>; })}</Card></View>}
      </ScrollView>}
      {!busy && !cut && <View style={s.box}>
        <TextInput accessibilityLabel="Request" style={s.request} multiline value={text} onChangeText={setText} placeholder="What would you like to do?" placeholderTextColor={C.dim} />
        <View style={s.boxRow}><T dim>{HARNESS ? "Test build" : settings.model ? `AI ready: ${settings.model.model}` : "No AI yet. Open Model."}</T><Button primary label="Send" onPress={send} disabled={!text.trim()} /></View>
      </View>}
    </View>
  </AboveKeyboard>;
}

function DetailsForm({ r, answer }: { r: DetailsRequest; answer(v: { values: Record<string, string>; save: boolean } | null): void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(r.fields.map((f) => [f.name, f.options.length === 0 || f.options.includes(f.value) ? f.value : ""])));
  const [keep, setKeep] = useState(true);
  const missing = r.fields.some((f) => f.required && !values[f.name]?.trim());
  const set = (k: string, v: string): void => setValues((x) => ({ ...x, [k]: v }));
  const modes: Record<string, "email" | "tel" | "decimal"> = { email: "email", tel: "tel", number: "decimal" };
  return <Card tone="ask">
    <T bold>{r.whole ? `Everything for all ${r.pages} ${r.pages === 1 ? "page" : "pages"}` : "Details for this page"}</T>
    <T>{new URL(r.site).host} will receive these. The AI sees only the names.{r.whole ? " I will press Next on pages that have not changed. You press the final button." : ""}</T>
    {r.fields.map((f, i) => <View key={f.name} style={{ gap: 6 }}>{r.whole && f.page !== r.fields[i - 1]?.page && <T dim>{f.page}</T>}
      {f.options.length > 0
        ? <><T dim>{f.label}{f.required ? "" : " (optional)"}</T><Row>{f.options.map((o) => <Button key={o} label={o} primary={values[f.name] === o} onPress={() => set(f.name, values[f.name] === o ? "" : o)} />)}</Row></>
        : <Field testID={`detail-${f.name}`} label={`${f.label}${f.required ? "" : " (optional)"}`} value={values[f.name] ?? ""} onChangeText={(v) => set(f.name, v)} inputMode={modes[f.format] ?? "text"} placeholder={f.format === "date" ? "YYYY-MM-DD" : ""} autoComplete="off" />}</View>)}
    <View style={s.boxRow}><View style={s.fill}><T>Save encrypted on this phone for next time</T></View><Switch accessibilityLabel="Save encrypted for next time" value={keep} onValueChange={setKeep} /></View>
    <Row><Button primary label="Continue" disabled={missing} onPress={() => answer({ values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()] as const).filter(([, v]) => v !== "")), save: keep })} /><Button label="Stop task" onPress={() => answer(null)} /></Row>
  </Card>;
}

function Action({ a, title, children }: { a: ActionSummary; title: string; children: ReactNode }) {
  const risky = a.evidence === "L3" || a.quarantined;
  return <Card tone={risky ? "warn" : "ask"}><T bold>{title}</T><T>{goalText(a.goal)}</T><T dim>Site: {a.site}</T><T dim>Button: {a.control}</T>{a.item !== "" && <T dim>Item: {a.item}</T>}
    {risky && <T>Check carefully. {a.quarantined ? "This page tries to instruct the AI." : `${a.why}.`}</T>}<Row>{children}</Row></Card>;
}

const PROVIDERS: Record<ProviderId, string> = { anthropic: "Anthropic", openai: "OpenAI", gemini: "Google Gemini", groq: "Groq", compatible: "Compatible" };

function ModelScreen({ settings, save, done }: { settings: Settings; save(s: Settings): Promise<void>; done(): void }) {
  const [provider, setProvider] = useState<ProviderId>(settings.model?.provider ?? "anthropic");
  const [model, setModel] = useState(settings.model?.model ?? DEFAULT_MODELS.anthropic);
  const [key, setKey] = useState("");
  const [base, setBase] = useState(settings.model?.baseUrl ?? "");
  const [text, setText] = useState(settings.privacyMode === "standard");
  const [err, setErr] = useState("");
  const [wait, setWait] = useState(false);
  const saved = settings.model?.provider === provider ? settings.model : null;
  const submit = async (): Promise<void> => {
    const m: ModelConfig = { provider, model: model.trim(), apiKey: key.trim() || (saved?.apiKey ?? ""), ...(provider === "compatible" ? { baseUrl: base.trim() } : {}) };
    setErr("");
    if (!m.model || (!m.apiKey && provider !== "compatible")) { setErr("Enter the model name and API key."); return; }
    // Plain HTTP to this phone is not allowed in the Android app.
    try { if (!providerBase(m).startsWith("https:")) throw new Error(); } catch { setErr("Use a public https address."); return; }
    setWait(true);
    try { await testModel(m, { fetch: safeFetch }); await save({ ...settings, model: m, privacyMode: text ? "standard" : "strict" }); done(); }
    catch (e) { setErr(e instanceof ModelError ? reasonText(`MODEL_${e.code}`) : "The test failed."); } finally { setWait(false); }
  };
  return <>
    <T bold>Model</T><T dim>Requests go from this phone straight to the provider you choose, using your key. Your provider may charge you. For adults only.</T>
    <Row>{(Object.keys(PROVIDERS) as ProviderId[]).map((p) => <Button key={p} primary={p === provider} label={PROVIDERS[p]} onPress={() => { setProvider(p); setModel(settings.model?.provider === p ? settings.model.model : DEFAULT_MODELS[p]); setKey(""); }} />)}</Row>
    {provider === "compatible" && <Field label="Address" value={base} onChangeText={setBase} inputMode="url" placeholder="https://example.com/v1" />}
    <Field label="Model name" value={model} onChangeText={setModel} />
    <Field label="API key" value={key} onChangeText={setKey} secureTextEntry placeholder={saved ? "Saved. Leave empty to keep it." : ""} />
    <View style={s.boxRow}><View style={s.fill}><T>Also send page text, with private data removed</T></View><Switch accessibilityLabel="Also send page text" value={text} onValueChange={setText} /></View>
    {err !== "" && <T err>{err}</T>}
    <Button primary label={wait ? "Please wait…" : "Test and save"} disabled={wait} onPress={() => void submit()} />
    {settings.model && <Button label="Delete saved model and key" onPress={() => void save({ ...settings, model: null })} />}
  </>;
}

function Details({ settings, save }: { settings: Settings; save(s: Settings): Promise<void> }) {
  const [shown, setShown] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [err, setErr] = useState("");
  const add = async (): Promise<void> => {
    const words = name.trim().toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/).filter(Boolean);
    const k = words.map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join("");
    if (!/^[a-z][a-zA-Z0-9]{0,39}$/.test(k) || !value.trim()) { setErr("Enter a short name in English letters and a value."); return; }
    if (/password|passcode|\botp\b|\bpin\b|cvv|card/.test(words.join(" ")) && !/pin ?code/.test(words.join(" "))) { setErr("Passwords, codes and card numbers cannot be saved here."); return; }
    await save({ ...settings, details: { ...settings.details, [k]: value.trim() } });
    setErr(""); setName(""); setValue("");
  };
  return <>
    <T bold>Saved details</T><T dim>Hidden from AI. The website receives the real value only after you allow it.</T>
    {Object.entries(settings.details).map(([k, v]) => <Card key={k}><T dim>{nameText(k)}</T><T>{shown === k ? v : mask(v)}</T><Row><Button label={shown === k ? "Hide" : "Show"} onPress={() => setShown(shown === k ? null : k)} /><Button label={`Delete ${nameText(k)}`} onPress={() => { const { [k]: _gone, ...rest } = settings.details; void save({ ...settings, details: rest }); }} /></Row></Card>)}
    <Field label="Name" value={name} onChangeText={setName} placeholder="Full name, Email, Phone" />
    <Field label="Value" value={value} onChangeText={setValue} autoComplete="off" />
    {err !== "" && <T err>{err}</T>}
    <Button primary label="Add" onPress={() => void add()} />
  </>;
}

function History({ clearSites }: { clearSites(): Promise<void> }) {
  const [clear, setClear] = useState<"idle" | "ask" | "done">("idle");
  const [learned, setLearned] = useState<Catalog[]>([]);
  const [items, setItems] = useState<{ run: RunRecord; open: OperationRecord[] }[] | null>(null);
  const load = useCallback(async () => { const j = await openJournal(); setLearned(await j.knowledge.list()); setItems(await Promise.all((await j.listRuns()).map(async (run) => ({ run, open: await j.unresolved({ runId: run.runId }) })))); }, []);
  useEffect(() => { void load(); }, [load]);
  const resolve = async (op: OperationRecord, yes: boolean): Promise<void> => {
    const j = await openJournal();
    await j.transition(op.operationId, yes ? "VERIFIED" : "NOT_APPLIED");
    const run = await j.getRun(op.runId);
    if (run) await j.updateRun(op.runId, { status: yes ? "DONE" : "NOT_DONE", outcomes: { ...run.outcomes, [op.goalId]: { status: yes ? "DONE" : "NOT_DONE", reason: yes ? "APPLIED" : "NOT_APPLIED", evidence: ["Confirmed by you"] } } });
    await load();
  };
  return <>
    <T bold>History</T>
    {items?.length === 0 && <T dim>No tasks yet. Tasks are kept on this phone for 30 days.</T>}
    {items?.map(({ run, open }) => <Card key={run.runId} {...(open.length ? { tone: "warn" as const } : {})}>
      <T bold>{run.goals.map(goalText).join(", ")}</T><T dim>{new URL(run.startUrl).host} · {new Date(run.createdAt).toLocaleString()}</T><T>{STATUS_TEXT[run.status]}</T>
      {open.map((op) => <View key={op.operationId} style={{ gap: 8 }}><T>Check the site. Did “{goalText(op)}” happen?</T><Row><Button label="Yes, it did" onPress={() => void resolve(op, true)} /><Button label="No, it did not" onPress={() => void resolve(op, false)} /></Row></View>)}
      <Row><Button label="Action log" onPress={() => void openJournal().then((j) => j.events(run.runId)).then((e) => Share.share({ title: "action-log.jsonl", message: toJsonl(run, e) }))} />
        {open.length === 0 && <Button label="Delete" onPress={() => void openJournal().then((j) => j.deleteRun(run.runId)).then(load)} />}</Row>
    </Card>)}
    <T bold>Learned forms</T><T dim>Page order and field names from finished tasks. Your answers are not part of this.</T>
    {learned.map((c) => <Card key={c.id}><T>{goalText({ operation: c.operation, resource: c.topic })} · {new URL(c.origin).host}</T>
      {c.workflow.map((p, i) => <T dim key={p.page}>{i + 1}. {p.title}{c.form.filter((f) => f.page === p.page).map((f) => `: ${f.fields.map((x) => x.label).join(", ")}`).join("")}</T>)}
      <T dim>{learnedFields(c).length} fields · used {c.runs} {c.runs === 1 ? "time" : "times"} · version {c.version}</T>
      <Button label="Forget" onPress={() => void openJournal().then((j) => j.knowledge.remove(c.id)).then(load)} /></Card>)}
    <T bold>Website data</T><T dim>Cookies and site data stay in this app so that you remain signed in.</T>
    {clear === "ask" ? <Card tone="warn"><T>This signs you out of every site in this app.</T><Row><Button label="Clear now" onPress={() => void clearSites().then(() => setClear("done"))} /><Button label="Keep" onPress={() => setClear("idle")} /></Row></Card>
      : clear === "done" ? <T>Cleared.</T> : <Button label="Clear website data" onPress={() => setClear("ask")} />}
  </>;
}

const s = StyleSheet.create({
  fill: { flex: 1 }, gone: { display: "none" }, shrink: { flexShrink: 1 }, page: { padding: 16, gap: 14 }, pad: { paddingHorizontal: 16, paddingBottom: 8 },
  text: { color: C.text, fontSize: 15, lineHeight: 21 }, row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  start: { ...StyleSheet.absoluteFill, backgroundColor: "#fff", padding: 24, gap: 8 }, startTitle: { color: "#111", fontSize: 20, fontWeight: "600" }, startText: { color: "#444", fontSize: 15, lineHeight: 21 },
  bar: { flexDirection: "row", alignItems: "center", gap: 4, padding: 6, borderBottomWidth: 1, borderColor: "#e4e4e7", backgroundColor: "#fafaf9" },
  barButton: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }, barText: { fontSize: 22, color: "#222" },
  address: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: "#e4e4e7", borderRadius: 8, paddingHorizontal: 10, fontFamily: "monospace", fontSize: 13, color: "#111", backgroundColor: "#fff" },
  badge: { backgroundColor: "#e7f4ea", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 }, badgeText: { color: C.private, fontSize: 11 },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16 }, sheetOpen: { maxHeight: "62%" }, sheetTurn: { maxHeight: "42%" }, sheetSmall: { maxHeight: "30%" },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 6 }, headTitle: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  pill: { width: 42, height: 18, borderRadius: 9, backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }, eye: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#222" },
  body: { paddingHorizontal: 16, paddingBottom: 12, gap: 12 }, me: { alignSelf: "flex-end", maxWidth: "88%", backgroundColor: C.card, borderRadius: 12, padding: 10 },
  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, gap: 8 },
  button: { minHeight: 44, justifyContent: "center", backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 22, paddingHorizontal: 16 }, primary: { backgroundColor: "#fff", borderColor: "#fff" }, buttonText: { color: C.text, fontSize: 15 },
  box: { margin: 10, marginTop: 0, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }, boxRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  request: { color: C.text, fontSize: 15, minHeight: 40, maxHeight: 110, textAlignVertical: "top" }, input: { minHeight: 46, color: C.text, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
});
