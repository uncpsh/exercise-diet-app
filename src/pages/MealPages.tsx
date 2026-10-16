/**
 * 记一餐（SPEC 5.3）：拍照 / 文字 → AI 估算 → 确认页；复用；手动。
 * AI 结果必须经确认页才保存；失败、超时、未配置时保留输入并引导手动记录。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteMeal, saveMeal } from '../db';
import { useToday } from '../hooks/useToday';
import { AiError, estimateFood, fetchAiStatus, type AiStatus, type EstimatedItem } from '../lib/aiClient';
import { compressImage, makeThumbnail } from '../lib/image';
import { newId } from '../lib/id';
import { isValidIsoDate, monthDayLabel, shortDate, weekdayLabel } from '../lib/date';
import { defaultMealType, itemTotals, MEAL_LABEL, MEAL_ORDER, scaleItem } from '../domain/diet';
import type { FoodItem, Meal } from '../schema/userData';
import { Button, Card, Field, NumberInput, Segmented } from '../ui/primitives';

type MealType = Meal['mealType'];
type Source = Meal['source'];

const MEAL_OPTIONS = MEAL_ORDER.map((m) => ({ value: m, label: MEAL_LABEL[m] }));

function toItem(e: Partial<EstimatedItem> & { name: string }, source: FoodItem['source']): FoodItem {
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
  source: Source;
  thumbnail: string | null;
  isFavorite: boolean;
  note: string | null;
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
  const today = useToday();
  const date = params.date && isValidIsoDate(params.date) ? params.date : today;
  const back = useBack(date === today ? '/diet' : `/diet/${date}`);
  const settings = useLiveQuery(() => db.settings.get('singleton'));
  const [mealType, setMealType] = useState<MealType>(() => (date === today ? defaultMealType(new Date().getHours()) : 'lunch'));
  const [mode, setMode] = useState<'choose' | 'text' | 'reuse' | 'busy' | 'failed' | 'confirm'>('choose');
  const [ai, setAi] = useState<AiStatus | 'checking'>('checking');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ base64: string; mediaType: string; thumb: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const lastInput = useRef<'photo' | 'text'>('text');
  const cameraRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void fetchAiStatus().then((s) => alive && setAi(s));
    return () => {
      alive = false;
    };
  }, []);

  const aiReady = ai === 'ready';
  const aiLabel = ai === 'checking' ? '检查中…' : ai === 'not_configured' ? '未配置' : ai === 'offline' ? '离线' : ai === 'unavailable' ? '不可用' : '';

  function confirmWith(items: FoodItem[], source: Source, extra: Partial<Draft> = {}) {
    setDraft({ date, mealType, items, source, thumbnail: null, isFavorite: false, note: null, ...extra });
    setMode('confirm');
  }

  async function runAi(input: { image?: { base64: string; mediaType: string }; text?: string }) {
    setMode('busy');
    setError(null);
    try {
      const result = await estimateFood(input);
      confirmWith(
        result.items.map((i) => toItem(i, input.image ? 'photo' : 'text')),
        input.image ? 'photo' : 'text',
        { thumbnail: input.image && settings?.saveThumbnails !== false ? (photo?.thumb ?? null) : null, note: result.note || null },
      );
    } catch (e) {
      setError(e instanceof AiError ? e.message : 'AI 估算失败，请手动记录。');
      setMode('failed');
    }
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    lastInput.current = 'photo';
    setMode('busy');
    try {
      const [img, thumb] = await Promise.all([compressImage(file, 1024), makeThumbnail(file)]);
      const p = { base64: img.base64, mediaType: img.mediaType, thumb };
      setPhoto(p);
      setMode('busy');
      setError(null);
      try {
        const result = await estimateFood({ image: p });
        confirmWith(
          result.items.map((i) => toItem(i, 'photo')),
          'photo',
          { thumbnail: settings?.saveThumbnails !== false ? thumb : null, note: result.note || null },
        );
      } catch (e) {
        setError(e instanceof AiError ? e.message : 'AI 估算失败，请手动记录。');
        setMode('failed');
      }
    } catch {
      setError('这张照片读不出来，换一张或手动记录。');
      setMode('failed');
    }
  }

  function manual() {
    const name = lastInput.current === 'text' && text.trim() ? text.trim().slice(0, 40) : '';
    confirmWith([toItem({ name }, 'manual')], 'manual', { thumbnail: lastInput.current === 'photo' && photo && settings?.saveThumbnails !== false ? photo.thumb : null });
  }

  if (mode === 'confirm' && draft) {
    return <MealEditor initial={draft} isNew onSaved={back} onCancel={() => setMode('choose')} />;
  }

  return (
    <main className="space-y-4 px-4 pt-safe pb-4">
      <header className="flex items-center gap-2 pt-4">
        <button type="button" onClick={back} className="min-h-11 min-w-11 rounded-xl text-2xl text-slate-600" aria-label="返回">
          ‹
        </button>
        <h1 className="text-xl font-bold text-ink">记一餐</h1>
        <span className="text-sm text-slate-500">
          {date === today ? '今天' : `${monthDayLabel(date)} ${weekdayLabel(date)}`}
        </span>
      </header>

      <Field label="餐次">
        <Segmented label="餐次" value={mealType} onChange={setMealType} options={MEAL_OPTIONS} />
      </Field>

      {photo && (mode === 'busy' || mode === 'failed') && lastInput.current === 'photo' && <img src={photo.thumb} alt="这一餐的照片" className="h-32 w-32 rounded-2xl object-cover" />}

      {mode === 'busy' && (
        <Card>
          <p className="text-center text-slate-600" role="status">
            AI 估算中…（最多 15 秒）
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
          {aiReady && (
            <Button block onClick={() => (lastInput.current === 'photo' && photo ? runAi({ image: photo }) : lastInput.current === 'text' ? setMode('text') : setMode('choose'))}>
              {lastInput.current === 'text' ? '修改描述再试' : '重试'}
            </Button>
          )}
        </Card>
      )}

      {mode === 'choose' && (
        <div className="space-y-3">
          {!aiReady && ai !== 'checking' && (
            <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-600" data-testid="ai-status">
              {ai === 'not_configured' ? 'AI 估算未配置（服务器上没有设置 API key），可以用复用或手动记录。' : ai === 'offline' ? '现在离线，AI 估算需要联网；复用和手动记录可以离线用。' : 'AI 估算暂时不可用，可以用复用或手动记录。'}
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
            <Button size="lg" onClick={() => setMode('reuse')}>
              ♻️ 复用
            </Button>
          </div>
          <Button block variant="ghost" onClick={manual}>
            手动填写
          </Button>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label="拍照" data-testid="photo-camera" onChange={(e) => onPhoto(e.target.files?.[0])} />
          <input ref={albumRef} type="file" accept="image/*" className="hidden" aria-label="从相册选" data-testid="photo-album" onChange={(e) => onPhoto(e.target.files?.[0])} />
        </div>
      )}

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
            disabled={!text.trim()}
            onClick={() => {
              lastInput.current = 'text';
              void runAi({ text: text.trim() });
            }}
          >
            AI 估算
          </Button>
          <Button block variant="ghost" onClick={() => setMode('choose')}>
            返回
          </Button>
        </Card>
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
    return sorted.filter((m) => {
      const key = m.items.map((i) => `${i.name}|${i.servings}|${i.kcal}`).join(';');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 40);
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
            className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-slate-200/70 active:bg-slate-50"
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
            <span className="text-slate-400">›</span>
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
  return <MealEditor initial={{ ...meal }} onSaved={() => (canGoBack ? navigate(-1) : back())} onCancel={back} />;
}

// ---------------------------------------------------------------- 确认 / 编辑页

const CONFIDENCE_LABEL = { high: '高', medium: '中', low: '低' } as const;

function MealEditor({ initial, isNew, onSaved, onCancel }: { initial: Draft; isNew?: boolean; onSaved: () => void; onCancel: () => void }) {
  const [date, setDate] = useState(initial.date);
  const [mealType, setMealType] = useState<MealType>(initial.mealType);
  const [items, setItems] = useState<FoodItem[]>(initial.items);
  const [favorite, setFavorite] = useState(initial.isFavorite);
  const totals = itemTotals(items);
  const valid = items.length > 0 && items.every((i) => i.name.trim());

  const update = (id: string, patch: Partial<FoodItem>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  async function save() {
    if (!valid) return;
    await saveMeal({
      id: initial.id,
      date,
      mealType,
      items: items.map((i) => ({ ...i, name: i.name.trim(), portion: i.portion.trim() })),
      source: initial.source,
      isFavorite: favorite,
      thumbnail: initial.thumbnail,
      note: initial.note,
    });
    onSaved();
  }

  return (
    <main className="space-y-4 px-4 pt-safe pb-28">
      <header className="flex items-center gap-2 pt-4">
        <button type="button" onClick={onCancel} className="min-h-11 min-w-11 rounded-xl text-2xl text-slate-600" aria-label="返回">
          ‹
        </button>
        <h1 className="flex-1 text-xl font-bold text-ink">{isNew ? '确认这一餐' : '编辑这一餐'}</h1>
        <button type="button" aria-pressed={favorite} onClick={() => setFavorite((v) => !v)} className="min-h-11 rounded-xl px-3 text-sm text-slate-600">
          {favorite ? '★ 已收藏' : '☆ 收藏'}
        </button>
      </header>

      {isNew && initial.source !== 'manual' && initial.source !== 'reuse' && <p className="rounded-xl bg-accent-soft/60 p-3 text-sm text-ink">AI 估算结果，确认或修改后才会保存。{initial.note}</p>}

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
            <Card className="space-y-2" >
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
                  <button type="button" className="min-h-11 min-w-10 text-lg text-slate-600" aria-label={`第 ${idx + 1} 项少一点`} onClick={() => setItems((l) => l.map((i) => (i.id === item.id ? scaleItem(i, Math.max(0.25, i.servings - 0.25)) : i)))}>
                    −
                  </button>
                  <span className="min-w-12 text-center text-sm font-semibold tabular-nums" data-testid="servings">
                    ×{item.servings}
                  </span>
                  <button type="button" className="min-h-11 min-w-10 text-lg text-slate-600" aria-label={`第 ${idx + 1} 项多一点`} onClick={() => setItems((l) => l.map((i) => (i.id === item.id ? scaleItem(i, i.servings + 0.25) : i)))}>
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
                ).map(([key, label, unit]) => (
                  <label key={key} className="block">
                    <span className="mb-0.5 block text-[11px] text-slate-500">
                      {label}（{unit}）
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={Number.isFinite(item[key]) ? item[key] : 0}
                      aria-label={`第 ${idx + 1} 项${label}`}
                      onChange={(e) => update(item.id, { [key]: Math.max(0, Number(e.target.value) || 0) })}
                      className="min-h-11 w-full rounded-lg bg-white px-2 text-sm font-semibold tabular-nums ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent"
                    />
                  </label>
                ))}
              </div>
              {item.confidence && <p className="text-xs text-slate-500">AI 估算可信度：{CONFIDENCE_LABEL[item.confidence]}</p>}
            </Card>
          </li>
        ))}
      </ul>
      <Button block variant="outline" onClick={() => setItems((l) => [...l, toItem({ name: '' }, 'manual')])}>
        + 添加一项
      </Button>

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
