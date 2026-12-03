/**
 * 记一餐（SPEC 6.3）：拍照 / 文字 → AI 估算；扫条码；拍营养成分表；搜索食物；复用；手动。
 * 所有方式最后都进确认页，AI 结果必须确认才保存；失败、超时、未配置时保留输入并引导其他方式。
 * 新记的每条食物自动存进个人食物库（同名合并）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteMeal, saveMeal, saveNewMealWithLibrary, type LibraryExtra } from '../db';
import { useToday } from '../hooks/useToday';
import { AiError, estimateFood, fetchAiStatus, type AiStatus, type EstimatedItem } from '../lib/aiClient';
import { lookupBarcode, readNutritionLabel, takePendingPhoto, type LabelResult } from '../lib/foodData';
import { compressImage, makeThumbnail } from '../lib/image';
import { newId } from '../lib/id';
import { isValidIsoDate, monthDayLabel, shortDate, weekdayLabel } from '../lib/date';
import { defaultMealType, itemTotals, MEAL_LABEL, MEAL_ORDER, scaleItem } from '../domain/diet';
import type { FoodItem, FoodSource, Meal } from '../schema/userData';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { FoodAmount, FoodSearch, LabelForm, type PickableFood } from '../components/FoodPicker';
import { Button, Card, Field, Segmented, Sheet } from '../ui/primitives';
import { ParallaxHero } from '../components/LargeTitle';
import { SwipeRow } from '../components/Gestures';

type MealType = Meal['mealType'];
type Mode = 'choose' | 'text' | 'reuse' | 'search' | 'scan' | 'label' | 'labelCheck' | 'amount' | 'busy' | 'failed' | 'confirm';

const MEAL_OPTIONS = MEAL_ORDER.map((m) => ({ value: m, label: MEAL_LABEL[m] }));
const isMealType = (v: string | null): v is MealType => !!v && (MEAL_ORDER as string[]).includes(v);

function toItem(e: Partial<EstimatedItem> & { name: string }, source: FoodSource): FoodItem {
  return {
    id: newId(),
    name: e.name,
    portion: e.portion ?? '',
    servings: 1,
    grams: e.grams ?? null,
    source,
    myFoodId: null,
    kcal: e.kcal ?? 0,
    proteinG: e.proteinG ?? 0,
    carbsG: e.carbsG ?? 0,
    fatG: e.fatG ?? 0,
    confidence: e.confidence ?? null,
  };
}

interface Draft {
  id?: string;
  date: string;
  mealType: MealType;
  items: FoodItem[];
  source: FoodSource;
  thumbnail: string | null;
  isFavorite: boolean;
  note: string | null;
  /** itemId → 存进个人食物库时用的准确营养 / 条码 */
  extras: Record<string, LibraryExtra>;
}

function useBack(fallback: string) {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  return () => navigate(from ?? fallback, { replace: true });
}

// ---------------------------------------------------------------- 新建

export function NewMealPage() {
  const params = useParams();
  const [search] = useSearchParams();
  const today = useToday();
  const date = params.date && isValidIsoDate(params.date) ? params.date : today;
  const back = useBack(date === today ? '/diet' : `/diet/${date}`);
  const settings = useLiveQuery(() => db.settings.get('singleton'));
  const presetMeal = search.get('meal');
  const [mealType, setMealType] = useState<MealType>(() => (isMealType(presetMeal) ? presetMeal : date === today ? defaultMealType(new Date().getHours()) : 'lunch'));
  const method = search.get('method');
  const [mode, setMode] = useState<Mode>(() => (method === 'text' || method === 'reuse' || method === 'search' || method === 'scan' ? (method as Mode) : 'choose'));
  const [ai, setAi] = useState<AiStatus | 'checking'>('checking');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ base64: string; mediaType: string; thumb: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyText, setBusyText] = useState('AI 估算中…（最多 15 秒）');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [picked, setPicked] = useState<{ food: PickableFood; source: FoodSource } | null>(null);
  const [label, setLabel] = useState<{ reading: LabelResult; note: string } | null>(null);
  /** 扫码没查到时记下条码，拍完营养成分表后关联到个人食物库 */
  const [pendingBarcode, setPendingBarcode] = useState<{ code: string; name: string | null } | null>(null);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const lastInput = useRef<'photo' | 'text' | 'label'>('text');
  const cameraRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const labelCameraRef = useRef<HTMLInputElement>(null);
  const labelAlbumRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void fetchAiStatus().then((s) => alive && setAi(s));
    return () => {
      alive = false;
    };
  }, []);

  const aiReady = ai === 'ready';
  const aiLabel = ai === 'checking' ? '检查中…' : ai === 'not_configured' ? '未配置' : ai === 'offline' ? '离线' : ai === 'unavailable' ? '不可用' : '';
  const keepThumb = settings?.saveThumbnails !== false;

  function confirmWith(items: FoodItem[], source: FoodSource, extra: Partial<Draft> = {}) {
    setDraft({ date, mealType, items, source, thumbnail: null, isFavorite: false, note: null, extras: {}, ...extra });
    setMode('confirm');
  }

  function fail(message: string) {
    setError(message);
    setMode('failed');
  }

  async function runAi(input: { image?: { base64: string; mediaType: string; thumb?: string }; text?: string }) {
    setBusyText('AI 估算中…（最多 15 秒）');
    setMode('busy');
    setError(null);
    try {
      const result = await estimateFood(input);
      confirmWith(
        result.items.map((i) => toItem(i, input.image ? 'photo' : 'text')),
        input.image ? 'photo' : 'text',
        { thumbnail: input.image && keepThumb ? (input.image.thumb ?? null) : null, note: result.note || null },
      );
    } catch (e) {
      fail(e instanceof AiError ? e.message : 'AI 估算失败，请手动记录。');
    }
  }

  async function prepare(file: File) {
    const [img, thumb] = await Promise.all([compressImage(file, 1024), makeThumbnail(file)]);
    const p = { base64: img.base64, mediaType: img.mediaType, thumb };
    setPhoto(p);
    return p;
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    lastInput.current = 'photo';
    setMode('busy');
    try {
      await runAi({ image: await prepare(file) });
    } catch {
      fail('这张照片读不出来，换一张或手动记录。');
    }
  }

  // 饮食页快捷栏拍的照片
  useEffect(() => {
    const f = takePendingPhoto();
    if (f) void onPhoto(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onLabelPhoto(file: File | undefined) {
    if (!file) return;
    lastInput.current = 'label';
    setBusyText('读取营养成分表…（最多 15 秒）');
    setMode('busy');
    try {
      const p = await prepare(file);
      const r = await readNutritionLabel(p);
      setLabel({ reading: { ...r.label, productName: r.label.productName || pendingBarcode?.name || '' }, note: r.note });
      setMode('labelCheck');
    } catch (e) {
      fail(e instanceof AiError ? e.message : '这张照片读不出来，换一张或手动记录。');
    }
  }

  const onCode = useCallback(
    async (code: string) => {
      setBusyText(`查询条码 ${code}…`);
      setMode('busy');
      const r = await lookupBarcode(code);
      if (r.kind === 'mine') {
        const f = r.food;
        setPicked({
          food: { name: f.name, nutrition: f.nutrition, servingLabel: f.defaultServing?.label ?? null, servingGrams: f.defaultServing?.grams ?? null, myFoodId: f.id, extra: { nutrition: f.nutrition, barcode: code } },
          source: 'barcode',
        });
        setMode('amount');
      } else if (r.kind === 'found') {
        const p = r.product;
        const nutrition = { basis: p.basis, kcal: p.kcal!, proteinG: p.proteinG!, carbsG: p.carbsG!, fatG: p.fatG! };
        setPicked({
          food: {
            name: p.brand && !p.name.includes(p.brand) ? `${p.brand} ${p.name}` : p.name,
            nutrition,
            servingLabel: p.serving?.label ?? null,
            servingGrams: p.serving?.grams ?? null,
            extra: { nutrition, serving: p.serving, barcode: code },
          },
          source: 'barcode',
        });
        setMode('amount');
      } else if (r.kind === 'missing') {
        setPendingBarcode({ code, name: r.name });
        setScanMessage(r.name ? `查到了「${r.name}」，但没有营养数据。` : '这个条码没查到（国内商品很常见）。');
        setMode('label');
      } else {
        setScanMessage(r.message);
        setPendingBarcode({ code, name: null });
        setMode('label');
      }
    },
    [],
  );

  function manual() {
    const name = lastInput.current === 'text' && text.trim() ? text.trim().slice(0, 40) : '';
    confirmWith([toItem({ name }, 'manual')], 'manual', { thumbnail: lastInput.current === 'photo' && photo && keepThumb ? photo.thumb : null });
  }

  function addPicked(item: FoodItem, extra: LibraryExtra | undefined) {
    const extras = extra ? { [item.id]: extra } : {};
    const thumb = item.source === 'label' && photo && keepThumb ? photo.thumb : null;
    confirmWith([item], item.source, { extras, thumbnail: thumb });
  }

  if (mode === 'confirm' && draft) {
    return <MealEditor initial={draft} isNew onSaved={back} onCancel={() => setMode('choose')} />;
  }

  const header = (
    <header className="flex items-center gap-2 pt-4">
      <button type="button" onClick={mode === 'choose' ? back : () => setMode('choose')} className="press min-h-11 min-w-11 rounded-xl text-2xl text-slate-600" aria-label="返回">
        ‹
      </button>
      <h1 className="text-xl font-bold text-ink">记一餐</h1>
      <span className="text-sm text-slate-500">{date === today ? '今天' : `${monthDayLabel(date)} ${weekdayLabel(date)}`}</span>
    </header>
  );

  return (
    <main className="space-y-4 px-4 pt-safe pb-6">
      {header}
      <Field label="餐次">
        <Segmented label="餐次" value={mealType} onChange={setMealType} options={MEAL_OPTIONS} />
      </Field>

      {photo && (mode === 'busy' || mode === 'failed') && lastInput.current !== 'text' && <img src={photo.thumb} alt="照片" className="h-32 w-32 rounded-2xl object-cover" />}

      {mode === 'busy' && (
        <Card>
          <p className="text-center text-slate-600" role="status">
            {busyText}
          </p>
        </Card>
      )}

      {mode === 'failed' && (
        <Card className="space-y-3">
          <p className="text-slate-800" role="alert" data-testid="ai-error">
            {error}
          </p>
          <Button variant="primary" size="lg" block onClick={manual}>
            改为手动记录
          </Button>
          <Button block onClick={() => setMode('search')}>
            搜索食物
          </Button>
          {aiReady && (
            <Button
              block
              variant="ghost"
              onClick={() =>
                lastInput.current === 'photo' && photo ? runAi({ image: photo }) : lastInput.current === 'label' ? setMode('label') : lastInput.current === 'text' ? setMode('text') : setMode('choose')
              }
            >
              {lastInput.current === 'text' ? '修改描述再试' : '重试'}
            </Button>
          )}
        </Card>
      )}

      {mode === 'choose' && (
        <div className="space-y-3">
          {!aiReady && ai !== 'checking' && (
            <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-600" data-testid="ai-status">
              {ai === 'not_configured'
                ? 'AI 估算未配置（服务器上没有设置 API key）。可以用扫码、搜索、复用或手动记录。'
                : ai === 'offline'
                  ? '现在离线，AI 估算和扫码查询需要联网；搜索、复用和手动记录可以离线用。'
                  : 'AI 估算暂时不可用，可以用扫码、搜索、复用或手动记录。'}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" disabled={!aiReady} onClick={() => cameraRef.current?.click()}>
              📷 拍照{aiLabel && <span className="text-xs text-slate-500">（{aiLabel}）</span>}
            </Button>
            <Button size="lg" disabled={!aiReady} onClick={() => albumRef.current?.click()}>
              🖼 相册{aiLabel && <span className="text-xs text-slate-500">（{aiLabel}）</span>}
            </Button>
            <Button size="lg" disabled={!aiReady} onClick={() => setMode('text')}>
              ✍️ 文字描述{aiLabel && <span className="text-xs text-slate-500">（{aiLabel}）</span>}
            </Button>
            <Button size="lg" onClick={() => setMode('scan')}>
              ▦ 扫条码
            </Button>
            <Button size="lg" disabled={!aiReady} onClick={() => setMode('label')}>
              🏷 营养成分表{aiLabel && <span className="text-xs text-slate-500">（{aiLabel}）</span>}
            </Button>
            <Button size="lg" onClick={() => setMode('search')}>
              🔍 搜索食物
            </Button>
            <Button size="lg" onClick={() => setMode('reuse')}>
              ♻️ 复用
            </Button>
            <Button size="lg" onClick={manual}>
              手动填写
            </Button>
          </div>
        </div>
      )}

      {/* 文件选择框一直挂着：iOS 只能在点击时打开相机 */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label="拍照" data-testid="photo-camera" onChange={(e) => onPhoto(e.target.files?.[0])} />
      <input ref={albumRef} type="file" accept="image/*" className="hidden" aria-label="从相册选" data-testid="photo-album" onChange={(e) => onPhoto(e.target.files?.[0])} />
      <input ref={labelCameraRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label="拍营养成分表" data-testid="label-camera" onChange={(e) => onLabelPhoto(e.target.files?.[0])} />
      <input ref={labelAlbumRef} type="file" accept="image/*" className="hidden" aria-label="从相册选营养成分表" data-testid="label-album" onChange={(e) => onLabelPhoto(e.target.files?.[0])} />

      {mode === 'text' && (
        <Card className="space-y-3">
          <label className="block space-y-2">
            <span className="text-sm font-medium text-slate-700">吃了什么</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="例如：一份宫保鸡丁盖饭 + 一杯无糖豆浆"
              className="w-full rounded-xl bg-white p-3 text-base ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent"
            />
          </label>
          <Button
            variant="primary"
            size="lg"
            block
            disabled={!text.trim() || !aiReady}
            onClick={() => {
              lastInput.current = 'text';
              void runAi({ text: text.trim() });
            }}
          >
            AI 估算
          </Button>
          {!aiReady && ai !== 'checking' && <p className="text-sm text-slate-500">AI 估算{aiLabel}，可以返回用搜索或手动记录。</p>}
          <Button block variant="ghost" onClick={() => setMode('choose')}>
            返回
          </Button>
        </Card>
      )}

      {mode === 'scan' && <BarcodeScanner onCode={onCode} />}

      {mode === 'label' && (
        <Card className="space-y-3">
          {scanMessage && (
            <p className="rounded-xl bg-ball-soft p-3 text-sm text-ink" data-testid="scan-message">
              {scanMessage}拍一下包装背面的营养成分表，保存后下次扫{pendingBarcode ? `这个条码（${pendingBarcode.code}）` : '同一条码'}会直接命中。
            </p>
          )}
          <p className="text-sm text-slate-600">拍清楚包装上的「营养成分表」，AI 会读出数值让你核对。</p>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" variant="primary" disabled={!aiReady} onClick={() => labelCameraRef.current?.click()}>
              📷 拍营养成分表
            </Button>
            <Button size="lg" disabled={!aiReady} onClick={() => labelAlbumRef.current?.click()}>
              🖼 从相册选
            </Button>
          </div>
          {!aiReady && ai !== 'checking' && <p className="text-sm text-slate-500">AI {aiLabel}，读不了营养成分表。可以手动填写。</p>}
          <Button block variant="ghost" onClick={manual}>
            手动填写
          </Button>
        </Card>
      )}

      {mode === 'labelCheck' && label && (
        <LabelForm
          initial={label.reading}
          note={label.note}
          onBack={() => setMode('label')}
          onConfirm={(food) => {
            setPicked({ food: { ...food, extra: { ...food.extra, barcode: pendingBarcode?.code ?? null } }, source: 'label' });
            setMode('amount');
          }}
        />
      )}

      {mode === 'amount' && picked && <FoodAmount food={picked.food} source={picked.source} onAdd={addPicked} onBack={() => setMode('choose')} />}

      {mode === 'search' && (
        <FoodSearch
          onPick={(food) => {
            setPicked({ food, source: 'search' });
            setMode('amount');
          }}
          onAiEstimate={
            aiReady
              ? (q) => {
                  setText(q);
                  lastInput.current = 'text';
                  void runAi({ text: q });
                }
              : undefined
          }
          onManual={(q) => confirmWith([toItem({ name: q }, 'manual')], 'manual')}
        />
      )}

      {mode === 'reuse' && <ReuseList date={date} onPick={(m) => confirmWith(m.items.map((i) => ({ ...i, id: newId(), source: 'reuse' as const })), 'reuse', { thumbnail: m.thumbnail })} onBack={() => setMode('choose')} />}
    </main>
  );
}

function ReuseList({ date, onPick, onBack }: { date: string; onPick: (m: Meal) => void; onBack: () => void }) {
  const meals = useLiveQuery(() => db.meals.orderBy('updatedAt').reverse().limit(200).toArray());
  const list = useMemo(() => {
    if (!meals) return [];
    const seen = new Set<string>();
    const sorted = [...meals.filter((m) => m.isFavorite), ...meals.filter((m) => !m.isFavorite)];
    return sorted
      .filter((m) => {
        const key = m.items.map((i) => `${i.name}|${i.servings}|${i.kcal}`).join(';');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 40);
  }, [meals]);
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-ink">收藏和最近</h2>
        <Button size="sm" variant="ghost" onClick={onBack}>
          返回
        </Button>
      </div>
      {list.length === 0 && <p className="text-sm text-slate-500">还没有记过的餐。</p>}
      {list.map((m) => {
        const t = itemTotals(m.items);
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => onPick(m)}
            data-testid="reuse-row"
            className="press tile flex w-full items-center gap-3 rounded-2xl p-3 text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">
                {m.isFavorite && '★ '}
                {m.items.map((i) => i.name).join('、')}
              </span>
              <span className="block text-xs text-slate-500">
                {m.date === date ? '今天' : `${shortDate(m.date)} ${weekdayLabel(m.date)}`} · {MEAL_LABEL[m.mealType]} · {t.kcal} kcal · 蛋白质 {t.proteinG} g
              </span>
            </span>
            <span className="text-slate-500">›</span>
          </button>
        );
      })}
    </section>
  );
}

// ---------------------------------------------------------------- 编辑

export function EditMealPage() {
  const { id } = useParams();
  const meal = useLiveQuery(() => (id ? db.meals.get(id) : undefined), [id]);
  const navigate = useNavigate();
  if (meal === undefined) return <main className="p-6 text-slate-500">加载中…</main>;
  const back = () => navigate(`/diet/${meal.date}`, { replace: true });
  // 从列表点进来的返回上一页；直接打开链接的（没有上一页）回到那天的饮食页
  const canGoBack = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;
  return <MealEditor initial={{ ...meal, extras: {} }} onSaved={() => (canGoBack ? navigate(-1) : back())} onCancel={back} />;
}

// ---------------------------------------------------------------- 确认 / 编辑页

const CONFIDENCE_LABEL = { high: '高', medium: '中', low: '低' } as const;
const SOURCE_LABEL: Record<FoodSource, string> = { photo: '拍照', text: '文字', barcode: '扫码', label: '营养成分表', search: '搜索', reuse: '复用', manual: '手动' };

function MealEditor({ initial, isNew, onSaved, onCancel }: { initial: Draft; isNew?: boolean; onSaved: () => void; onCancel: () => void }) {
  const [date, setDate] = useState(initial.date);
  const [mealType, setMealType] = useState<MealType>(initial.mealType);
  const [items, setItems] = useState<FoodItem[]>(initial.items);
  const [extras, setExtras] = useState<Record<string, LibraryExtra>>(initial.extras);
  const [favorite, setFavorite] = useState(initial.isFavorite);
  const [searchOpen, setSearchOpen] = useState(false);
  const [picked, setPicked] = useState<PickableFood | null>(null);
  const totals = itemTotals(items);
  const valid = items.length > 0 && items.every((i) => i.name.trim());

  const update = (id: string, patch: Partial<FoodItem>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  async function save() {
    if (!valid) return;
    const meal = {
      date,
      mealType,
      items: items.map((i) => ({ ...i, name: i.name.trim(), portion: i.portion.trim() })),
      source: initial.source,
      isFavorite: favorite,
      thumbnail: initial.thumbnail,
      note: initial.note,
    };
    if (isNew) await saveNewMealWithLibrary(meal, extras);
    else await saveMeal({ ...meal, id: initial.id });
    onSaved();
  }

  const aiSourced = isNew && (initial.source === 'photo' || initial.source === 'text');

  return (
    <main className="space-y-4 px-4 pt-safe pb-28">
      <header className="flex items-center gap-2 pt-4">
        <button type="button" onClick={onCancel} className="press min-h-11 min-w-11 rounded-xl text-2xl text-slate-600" aria-label="返回">
          ‹
        </button>
        <h1 className="flex-1 text-xl font-bold text-ink">{isNew ? '确认这一餐' : '编辑这一餐'}</h1>
        <button type="button" aria-pressed={favorite} onClick={() => setFavorite((v) => !v)} className="min-h-11 rounded-xl px-3 text-sm text-slate-600">
          {favorite ? '★ 已收藏' : '☆ 收藏'}
        </button>
      </header>

      {!isNew && initial.thumbnail && <ParallaxHero src={initial.thumbnail} />}

      {aiSourced && <p className="rounded-xl bg-accent-soft/60 p-3 text-sm text-ink">AI 估算结果，确认或修改后才会保存。{initial.note}</p>}

      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <Field label="餐次">
          <Segmented label="确认餐次" value={mealType} onChange={setMealType} options={MEAL_OPTIONS} />
        </Field>
        <label className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">日期</span>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="这一餐的日期" className="min-h-11 rounded-xl bg-white px-2 ring-1 ring-slate-200" />
        </label>
      </div>

      <ul className="space-y-3">
        {items.map((item, idx) => (
          <li key={item.id}>
            {/* 左滑露出「删除」，和右上角「删除」按钮是同一个操作 */}
            <SwipeRow className="rounded-[22px]" onDelete={() => setItems((l) => l.filter((i) => i.id !== item.id))}>
              <Card className="space-y-2">
                <div className="flex items-center gap-2" data-testid="food-item">
                  <input
                    value={item.name}
                    onChange={(e) => update(item.id, { name: e.target.value })}
                    placeholder="食物名称"
                    aria-label={`第 ${idx + 1} 项名称`}
                    className="min-h-11 min-w-0 flex-1 rounded-xl bg-white px-3 font-medium ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent"
                  />
                  <Button size="sm" variant="ghost" aria-label={`删除第 ${idx + 1} 项`} onClick={() => setItems((l) => l.filter((i) => i.id !== item.id))}>
                    删除
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={item.portion}
                    onChange={(e) => update(item.id, { portion: e.target.value })}
                    placeholder="份量，如 1 碗（约 200 g）"
                    aria-label={`第 ${idx + 1} 项份量描述`}
                    className="min-h-11 min-w-0 flex-1 rounded-xl bg-white px-3 text-sm ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent"
                  />
                  <div className="flex items-center rounded-xl ring-1 ring-slate-200" role="group" aria-label={`第 ${idx + 1} 项份量倍数`}>
                    <button type="button" className="press min-h-11 min-w-10 text-lg text-slate-600" aria-label={`第 ${idx + 1} 项少一点`} onClick={() => setItems((l) => l.map((i) => (i.id === item.id ? scaleItem(i, Math.max(0.25, i.servings - 0.25)) : i)))}>
                      −
                    </button>
                    <span className="min-w-12 text-center text-sm font-semibold tabular-nums" data-testid="servings">
                      ×{item.servings}
                    </span>
                    <button type="button" className="press min-h-11 min-w-10 text-lg text-slate-600" aria-label={`第 ${idx + 1} 项多一点`} onClick={() => setItems((l) => l.map((i) => (i.id === item.id ? scaleItem(i, i.servings + 0.25) : i)))}>
                      +
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      ['kcal', '热量', 'kcal'],
                      ['proteinG', '蛋白质', 'g'],
                      ['carbsG', '碳水', 'g'],
                      ['fatG', '脂肪', 'g'],
                    ] as const
                  ).map(([key, lab, unit]) => (
                    <label key={key} className="block">
                      <span className="mb-0.5 block text-[11px] text-slate-500">
                        {lab}（{unit}）
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        value={Number.isFinite(item[key]) ? item[key] : 0}
                        aria-label={`第 ${idx + 1} 项${lab}`}
                        onChange={(e) => update(item.id, { [key]: Math.max(0, Number(e.target.value) || 0) })}
                        className="min-h-11 w-full rounded-lg bg-white px-2 text-sm font-semibold tabular-nums ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent"
                      />
                    </label>
                  ))}
                </div>
                <p className="text-xs text-slate-500">
                  {SOURCE_LABEL[item.source]}
                  {item.grams !== null && ` · 约 ${item.grams} g`}
                  {item.confidence && ` · AI 估算可信度：${CONFIDENCE_LABEL[item.confidence]}`}
                </p>
              </Card>
            </SwipeRow>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => setSearchOpen(true)}>
          🔍 搜索添加
        </Button>
        <Button variant="outline" onClick={() => setItems((l) => [...l, toItem({ name: '' }, 'manual')])}>
          + 手动添加
        </Button>
      </div>

      {!isNew && initial.id && (
        <Button
          block
          variant="danger"
          onClick={async () => {
            if (!confirm('删除这一餐？')) return;
            await deleteMeal(initial.id!);
            onCancel();
          }}
        >
          删除这一餐
        </Button>
      )}

      <Sheet
        open={searchOpen}
        onClose={() => {
          setSearchOpen(false);
          setPicked(null);
        }}
        title={picked ? '吃了多少' : '搜索添加'}
      >
        {picked ? (
          <FoodAmount
            food={picked}
            source="search"
            onBack={() => setPicked(null)}
            onAdd={(item, extra) => {
              setItems((l) => [...l, item]);
              if (extra) setExtras((x) => ({ ...x, [item.id]: extra }));
              setPicked(null);
              setSearchOpen(false);
            }}
          />
        ) : (
          <FoodSearch onPick={setPicked} autoFocus={false} onManual={(q) => (setItems((l) => [...l, toItem({ name: q }, 'manual')]), setSearchOpen(false))} />
        )}
      </Sheet>

      <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-2">
          <div className="flex-1 text-sm tabular-nums" data-testid="meal-total">
            <span className="font-bold text-ink">{totals.kcal} kcal</span>
            <span className="ml-2 text-slate-600">蛋白质 {totals.proteinG} g</span>
          </div>
          <Button variant="primary" disabled={!valid} onClick={save}>
            保存
          </Button>
        </div>
      </div>
    </main>
  );
}

