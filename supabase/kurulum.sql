-- Fixnote: Supabase kurulumu (Supabase > SQL Editor'da çalıştırılabilir; tekrar çalıştırmak güvenlidir).
-- 1) abonelikler: ödeme yapan kullanıcının uygulamayı hangi tarihe kadar kullanacağı (Stripe ya da elle).
-- 1b) ekip: Firma paketinde teknisyenler kendi girişleriyle sahibin firma hesabına bağlanır.
-- 2) firmalar + raporlar + rapor-dosyalari: servis kayıtları (firma bilgisi, şablonlar, raporlar,
--    fotoğraf ve imzalar). Her firma hesabı (sahibi ve ekibi) sadece kendi kayıtlarını görür; deneme
--    ya da abonelik bitince yeni kayıt ve değişiklik sunucuda da engellenir, okuma ve silme serbest kalır.
-- 3) ekip fonksiyonları: davet, katılma, liste, çıkarma (uygulama bunları rpc ile çağırır).
-- 4) hesap silme: kullanıcı Ayarlar'dan kendi hesabını ve kayıtlarını siler.
-- 5) ödeme kilidi: aynı kullanıcı için aynı anda tek ödeme sayfası hazırlanır (sadece sunucu).
-- 6) lisans kodları: kaldırıldı (görev 80'de kurulduysa silinir).
-- 7) kartla ödeme (iyzico): sipariş; ödeme iyzico'dan doğrulanınca lisans kendiliğinden açılır (Edge Functions).
-- 8) otomatik e-postalar (Brevo): hoş geldin, deneme yarın bitiyor, deneme bitti; zamanlayıcı ve Edge Function.

-- ============ 1) Abonelikler ============
create table if not exists public.abonelikler (
  user_id uuid primary key references auth.users (id) on delete cascade,
  bitis timestamptz not null,
  not_ text,
  olusturma timestamptz not null default now()
);

alter table public.abonelikler enable row level security;

-- İzinler: anonim kullanıcı tabloya hiç erişemez; giriş yapan kullanıcı sadece okuyabilir.
revoke all on table public.abonelikler from anon;
revoke insert, update, delete on table public.abonelikler from authenticated;
grant select on table public.abonelikler to authenticated;

-- Satırı Stripe webhook'u (app/api/odeme/webhook, gizli anahtarla) ya da Supabase paneli (Table Editor)
-- yazar; uygulama yazamaz. Okuma kuralı 1b'de (sahip ve ekibi, firma hesabının satırını okur).

-- Online ödeme (Stripe) bilgileri. Elle girilen satırlarda boş kalır.
alter table public.abonelikler add column if not exists stripe_musteri text;
alter table public.abonelikler add column if not exists stripe_abonelik text;
alter table public.abonelikler add column if not exists plan text;
alter table public.abonelikler add column if not exists donem text;
alter table public.abonelikler add column if not exists durum text;
-- Abonelik dönem sonunda yenilenecek mi (iptal edilmişse false). Hesap silme buna bakar.
alter table public.abonelikler add column if not exists yenilenecek boolean;
alter table public.abonelikler add column if not exists guncelleme timestamptz not null default now();
create unique index if not exists abonelikler_stripe_musteri on public.abonelikler (stripe_musteri) where stripe_musteri is not null;
-- Stripe webhook'u satırı gizli anahtarla (service_role) yazar; bu projede service_role'ün yeni tablolara varsayılan yetkisi yok.
grant select, insert, update on table public.abonelikler to service_role;

-- ============ 1b) Ekip ============
-- Firma hesabı = sahibin hesabı (hesap_id = sahibin kullanıcı id'si). Teknisyen kendi girişiyle bu hesaba
-- bağlanır: firmanın kayıtlarını görür, rapor yazar ve düzenler. Rapor silme, firma bilgileri, şablonlar,
-- abonelik ve ekip yönetimi sahibindedir. Ekip sadece deneme süresinde ve Firma paketinde açıktır.
create table if not exists public.ekip_uyeleri (
  user_id uuid primary key references auth.users (id) on delete cascade,
  hesap_id uuid not null references auth.users (id) on delete cascade,
  ad text not null default '' check (char_length(ad) <= 80),
  katilma timestamptz not null default now(),
  constraint ekip_uyeleri_kendisi check (user_id <> hesap_id)
);
create index if not exists ekip_uyeleri_hesap on public.ekip_uyeleri (hesap_id);

-- Davet bağlantısı: tek kişilik, 7 gün geçerli.
create table if not exists public.ekip_davetleri (
  kod text primary key check (char_length(kod) between 32 and 80),
  hesap_id uuid not null references auth.users (id) on delete cascade,
  olusturma timestamptz not null default now(),
  bitis timestamptz not null default now() + interval '7 days',
  kullanan uuid references auth.users (id) on delete set null,
  kullanma timestamptz
);
create index if not exists ekip_davetleri_hesap on public.ekip_davetleri (hesap_id);

alter table public.ekip_uyeleri enable row level security;
alter table public.ekip_davetleri enable row level security;
-- Bu iki tabloya doğrudan erişim yok; her şey aşağıdaki fonksiyonlarla.
revoke all on table public.ekip_uyeleri, public.ekip_davetleri from anon, authenticated;

-- Giriş yapanın firma hesabı: ekipteyse sahibin id'si, değilse kendi id'si.
create or replace function public.hesap_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select e.hesap_id from public.ekip_uyeleri e where e.user_id = (select auth.uid())),
    (select auth.uid())
  );
$$;
revoke all on function public.hesap_id() from public, anon;
grant execute on function public.hesap_id() to authenticated;

-- Hesabın ekibi açık mı: sahibin denemesi sürüyor ya da Firma aboneliği var
-- (plan boş = elle girilmiş abonelik, Firma sayılır). 3 gün, DENEME_GUN ile aynı olmalı.
create or replace function public.ekip_acik(h uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from auth.users u where u.id = h and u.created_at > now() - interval '3 days')
      or exists (
           select 1 from public.abonelikler a
           where a.user_id = h and a.bitis > now() and coalesce(a.plan, 'firma') = 'firma'
         );
$$;
revoke all on function public.ekip_acik(uuid) from public, anon, authenticated;

-- Abonelik satırını sahip ve ekibi okur (teknisyenin uygulaması firmanın süresini gösterir).
drop policy if exists "kendi aboneligini okur" on public.abonelikler;
create policy "kendi aboneligini okur" on public.abonelikler
  for select to authenticated
  using (user_id = (select public.hesap_id()));

-- ============ 2) Servis kayıtları ============
-- Yazma izni: sahip için aboneliği süren ya da hesabı 3 günden yeni (deneme); teknisyen için
-- firmanın ekibi açık (deneme ya da Firma paketi). 3 gün, DENEME_GUN (app/components/supabase.ts) ile aynı.
create or replace function public.erisim_var()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.ekip_uyeleri e where e.user_id = (select auth.uid()))
      then public.ekip_acik(public.hesap_id())
    else exists (
           select 1 from public.abonelikler a
           where a.user_id = (select auth.uid()) and a.bitis > now()
         )
      or exists (
           select 1 from auth.users u
           where u.id = (select auth.uid()) and u.created_at > now() - interval '3 days'
         )
  end;
$$;
revoke all on function public.erisim_var() from public, anon;
grant execute on function public.erisim_var() to authenticated;

create or replace function public.guncelleme_yaz()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.guncelleme := now();
  return new;
end;
$$;

-- Firma bilgisi (rapor başlığı, logo dahil) ve kullanıcının kendi şablonları: hesap başına tek satır.
create table if not exists public.firmalar (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  firma jsonb not null default '{}'::jsonb check (jsonb_typeof(firma) = 'object' and octet_length(firma::text) < 2097152),
  sablonlar jsonb not null default '[]'::jsonb check (jsonb_typeof(sablonlar) = 'array' and octet_length(sablonlar::text) < 1048576),
  guncelleme timestamptz not null default now()
);

-- Raporlar: id uygulamada üretilir; fotoğraf ve imza "veri" içinde sadece dosya yolu olarak durur.
create table if not exists public.raporlar (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  no text not null check (char_length(no) between 1 and 40),
  veri jsonb not null check (jsonb_typeof(veri) = 'object' and octet_length(veri::text) < 1048576),
  olusturma timestamptz not null default now(),
  guncelleme timestamptz not null default now(),
  constraint raporlar_pkey primary key (user_id, id),
  constraint raporlar_no_tekil unique (user_id, no)
);
-- Raporu ilk yazan kişi (sahip ya da teknisyen); düzenlemede değişmez.
alter table public.raporlar add column if not exists yazan uuid default auth.uid() references auth.users (id) on delete set null;

drop trigger if exists firmalar_guncelleme on public.firmalar;
create trigger firmalar_guncelleme before update on public.firmalar
  for each row execute function public.guncelleme_yaz();
drop trigger if exists raporlar_guncelleme on public.raporlar;
create trigger raporlar_guncelleme before update on public.raporlar
  for each row execute function public.guncelleme_yaz();

alter table public.firmalar enable row level security;
alter table public.raporlar enable row level security;

revoke all on table public.firmalar, public.raporlar from anon;
grant select, insert, update, delete on table public.firmalar, public.raporlar to authenticated;

-- Firma bilgisini sahip ve ekibi okur; ekleme, değiştirme ve silme sadece sahibin.
drop policy if exists "firma oku" on public.firmalar;
create policy "firma oku" on public.firmalar for select to authenticated
  using (user_id = (select public.hesap_id()));
drop policy if exists "firma ekle" on public.firmalar;
create policy "firma ekle" on public.firmalar for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.erisim_var()));
drop policy if exists "firma guncelle" on public.firmalar;
create policy "firma guncelle" on public.firmalar for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and (select public.erisim_var()));
drop policy if exists "firma sil" on public.firmalar;
create policy "firma sil" on public.firmalar for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Raporları sahip ve ekibi okur, yazar ve düzenler; silme sadece sahibin.
drop policy if exists "rapor oku" on public.raporlar;
create policy "rapor oku" on public.raporlar for select to authenticated
  using (user_id = (select public.hesap_id()));
drop policy if exists "rapor ekle" on public.raporlar;
create policy "rapor ekle" on public.raporlar for insert to authenticated
  with check (user_id = (select public.hesap_id()) and (select public.erisim_var()));
drop policy if exists "rapor guncelle" on public.raporlar;
create policy "rapor guncelle" on public.raporlar for update to authenticated
  using (user_id = (select public.hesap_id()))
  with check (user_id = (select public.hesap_id()) and (select public.erisim_var()));
drop policy if exists "rapor sil" on public.raporlar;
create policy "rapor sil" on public.raporlar for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Fotoğraf ve imzalar: özel (herkese kapalı) depo; yol <firma hesabı id>/<rapor id>/<dosya>.
-- Sahip ve ekibi okur ve yükler; silme sadece sahibin.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rapor-dosyalari', 'rapor-dosyalari', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "rapor dosyasi oku" on storage.objects;
create policy "rapor dosyasi oku" on storage.objects for select to authenticated
  using (bucket_id = 'rapor-dosyalari' and (storage.foldername(name))[1] = (select public.hesap_id())::text);
drop policy if exists "rapor dosyasi yukle" on storage.objects;
create policy "rapor dosyasi yukle" on storage.objects for insert to authenticated
  with check (bucket_id = 'rapor-dosyalari' and (storage.foldername(name))[1] = (select public.hesap_id())::text and (select public.erisim_var()));
drop policy if exists "rapor dosyasi guncelle" on storage.objects;
create policy "rapor dosyasi guncelle" on storage.objects for update to authenticated
  using (bucket_id = 'rapor-dosyalari' and (storage.foldername(name))[1] = (select public.hesap_id())::text)
  with check (bucket_id = 'rapor-dosyalari' and (storage.foldername(name))[1] = (select public.hesap_id())::text and (select public.erisim_var()));
drop policy if exists "rapor dosyasi sil" on storage.objects;
create policy "rapor dosyasi sil" on storage.objects for delete to authenticated
  using (bucket_id = 'rapor-dosyalari' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ============ 3) Ekip fonksiyonları (uygulama rpc ile çağırır) ============
-- Hata mesajları uygulamada metne çevrilir: oturum, sahip_degil, paket, cok_davet, gecersiz,
-- kullanildi, suresi_doldu, kendi_davetin, zaten_ekipte, ekibin_var, kayitlarin_var, aboneligin_var, yok.

-- Giriş yapanın ekip durumu: firma hesabı, rolü, firma adı, ekip açık mı; sahip için ekip ve davet sayısı.
create or replace function public.ekip_durumu()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'hesap_id', h.id,
    'rol', case when h.id = (select auth.uid()) then 'sahip' else 'teknisyen' end,
    'sahip_olusturma', u.created_at,
    'firma_ad', coalesce((select f.firma ->> 'ad' from public.firmalar f where f.user_id = h.id), ''),
    'ekip_acik', public.ekip_acik(h.id),
    'uye_sayisi', (select count(*) from public.ekip_uyeleri e where e.hesap_id = h.id),
    'bekleyen_davet', (
      select count(*) from public.ekip_davetleri d
      where d.hesap_id = h.id and d.kullanma is null and d.bitis > now() and h.id = (select auth.uid())
    )
  )
  from (select public.hesap_id() as id) h
  join auth.users u on u.id = h.id;
$$;

-- Sahip yeni davet bağlantısı kodu oluşturur (tek kişilik, 7 gün; aynı anda en fazla 20 açık davet).
create or replace function public.davet_olustur()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  u uuid := (select auth.uid());
  k text;
begin
  if u is null then raise exception 'oturum'; end if;
  if exists (select 1 from public.ekip_uyeleri e where e.user_id = u) then raise exception 'sahip_degil'; end if;
  if not public.ekip_acik(u) then raise exception 'paket'; end if;
  if (select count(*) from public.ekip_davetleri d where d.hesap_id = u and d.kullanma is null and d.bitis > now()) >= 20 then
    raise exception 'cok_davet';
  end if;
  k := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.ekip_davetleri (kod, hesap_id) values (k, u);
  return k;
end;
$$;

-- Davet bağlantısı açılınca: geçerli mi ve hangi firmanın.
create or replace function public.davet_bilgisi(p_kod text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when d.kod is null then jsonb_build_object('durum', 'gecersiz')
    else jsonb_build_object(
      'durum', case
        when d.kullanma is not null then 'kullanildi'
        when d.bitis <= now() then 'suresi_doldu'
        else 'gecerli'
      end,
      'firma_ad', coalesce((select f.firma ->> 'ad' from public.firmalar f where f.user_id = d.hesap_id), ''),
      'kendi', d.hesap_id = (select auth.uid()),
      'uye', exists (select 1 from public.ekip_uyeleri e where e.user_id = (select auth.uid()) and e.hesap_id = d.hesap_id)
    )
  end
  from (select 1) x
  left join public.ekip_davetleri d on d.kod = p_kod;
$$;

-- Teknisyen davetle ekibe katılır. Kendi raporu, aboneliği ya da kendi ekibi olan hesap katılamaz
-- (o kayıtlar görünmez olurdu); bunun için ayrı bir e-postayla hesap açılır.
create or replace function public.ekibe_katil(p_kod text, p_ad text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  u uuid := (select auth.uid());
  d public.ekip_davetleri%rowtype;
begin
  if u is null then raise exception 'oturum'; end if;
  select * into d from public.ekip_davetleri where kod = p_kod for update;
  if not found then raise exception 'gecersiz'; end if;
  -- kullanma stays set even when the account that used the link is deleted (kullanan becomes null),
  -- so a used link never works again.
  if d.kullanma is not null then
    if d.kullanan = u and exists (select 1 from public.ekip_uyeleri e where e.user_id = u and e.hesap_id = d.hesap_id) then
      return jsonb_build_object('hesap_id', d.hesap_id);
    end if;
    raise exception 'kullanildi';
  end if;
  if d.bitis <= now() then raise exception 'suresi_doldu'; end if;
  if d.hesap_id = u then raise exception 'kendi_davetin'; end if;
  if exists (select 1 from public.ekip_uyeleri e where e.user_id = u) then raise exception 'zaten_ekipte'; end if;
  if exists (select 1 from public.ekip_uyeleri e where e.hesap_id = u) then raise exception 'ekibin_var'; end if;
  if exists (select 1 from public.raporlar r where r.user_id = u) then raise exception 'kayitlarin_var'; end if;
  if exists (select 1 from public.abonelikler a where a.user_id = u and a.bitis > now()) then raise exception 'aboneligin_var'; end if;
  if not public.ekip_acik(d.hesap_id) then raise exception 'paket'; end if;
  insert into public.ekip_uyeleri (user_id, hesap_id, ad) values (u, d.hesap_id, left(btrim(coalesce(p_ad, '')), 80));
  update public.ekip_davetleri set kullanan = u, kullanma = now() where kod = p_kod;
  return jsonb_build_object('hesap_id', d.hesap_id);
end;
$$;

-- Sahip ekibini görür (e-posta, ad, katılma tarihi).
create or replace function public.ekip_listesi()
returns table (user_id uuid, eposta text, ad text, katilma timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.user_id, u.email::text, e.ad, e.katilma
  from public.ekip_uyeleri e
  join auth.users u on u.id = e.user_id
  where e.hesap_id = (select auth.uid())
  order by e.katilma;
$$;

-- Sahip bir teknisyeni ekipten çıkarır; teknisyenin erişimi hemen biter, yazdığı raporlar firmada kalır.
create or replace function public.uye_cikar(p_uye uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from public.ekip_uyeleri e where e.user_id = p_uye and e.hesap_id = (select auth.uid());
  if not found then raise exception 'yok'; end if;
end;
$$;

-- Sahip kullanılmamış bütün davet bağlantılarını iptal eder.
create or replace function public.davetleri_iptal()
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with silinen as (
    delete from public.ekip_davetleri d
    where d.hesap_id = (select auth.uid()) and d.kullanma is null
    returning 1
  )
  select count(*)::integer from silinen;
$$;

-- Teknisyen ekipten kendisi ayrılır.
create or replace function public.ekipten_ayril()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.ekip_uyeleri e where e.user_id = (select auth.uid());
$$;

revoke all on function public.ekip_durumu(), public.davet_olustur(), public.davet_bilgisi(text),
  public.ekibe_katil(text, text), public.ekip_listesi(), public.uye_cikar(uuid),
  public.davetleri_iptal(), public.ekipten_ayril() from public, anon;
grant execute on function public.ekip_durumu(), public.davet_olustur(), public.davet_bilgisi(text),
  public.ekibe_katil(text, text), public.ekip_listesi(), public.uye_cikar(uuid),
  public.davetleri_iptal(), public.ekipten_ayril() to authenticated;

-- ============ 4) Hesap silme (uygulama rpc ile çağırır) ============
-- Kullanıcı kendi hesabını siler. Firma bilgisi, raporlar, abonelik satırı, ekip üyelikleri ve davetler
-- yabancı anahtarlarla (on delete cascade) birlikte silinir; sahip silinince teknisyenlerinin erişimi
-- biter. Teknisyen silinince yazdığı raporlar firmada kalır (yazan boşalır).
-- Fotoğraf ve imza dosyaları SQL ile silinemez: uygulama önce kendi klasörünü (<user id>/) depodan
-- boşaltır, klasörde dosya kaldıysa silme reddedilir (dosyalar_var).
-- Yenilenecek bir Stripe aboneliği varken silinmez (abonelik_aktif): önce Yönet > iptal. İptal edilmiş
-- ve dönem sonunu bekleyen abonelik silmeyi engellemez. Bitiş tarihi geçmiş olsa da yenilenecek abonelik
-- engeldir (ödeme alınamadı ve Stripe hâlâ tahsil etmeye çalışıyor olabilir).
-- p_kontrol = true: sadece kontrol eder (uygulama dosyaları silmeden önce sorar), hiçbir şey silmez.
create or replace function public.hesabimi_sil(p_kontrol boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  u uuid := (select auth.uid());
begin
  if u is null then raise exception 'oturum'; end if;
  if exists (
    select 1 from public.abonelikler a
    where a.user_id = u
      and a.stripe_abonelik is not null
      and coalesce(a.durum, '') in ('active', 'trialing', 'past_due')
      and coalesce(a.yenilenecek, true)
  ) then
    raise exception 'abonelik_aktif';
  end if;
  if p_kontrol then return; end if;
  if exists (
    select 1 from storage.objects o
    where o.bucket_id = 'rapor-dosyalari' and (storage.foldername(o.name))[1] = u::text
  ) then
    raise exception 'dosyalar_var';
  end if;
  delete from auth.users where id = u;
end;
$$;

revoke all on function public.hesabimi_sil(boolean) from public, anon;
grant execute on function public.hesabimi_sil(boolean) to authenticated;

-- ============ 5) Ödeme kilidi (sadece sunucu, gizli anahtarla rpc) ============
-- /api/odeme kilidi alır, Stripe'ta süren aboneliğe bakar, eski açık ödeme sayfalarını kapatır, yenisini
-- açar ve kilidi bırakır. Aynı anda gelen ikinci istek kilit boşalana kadar bekler; böylece iki ödeme
-- sayfası birlikte açık kalamaz. 30 saniyeden eski kilit (yarıda kalmış istek) geçersiz sayılır.
create table if not exists public.odeme_kilitleri (
  user_id uuid primary key references auth.users (id) on delete cascade,
  jeton uuid not null,
  zaman timestamptz not null default now()
);
alter table public.odeme_kilitleri enable row level security;
revoke all on table public.odeme_kilitleri from anon, authenticated;

-- Kilidi alırsa jeton döner, başka istek tutuyorsa null.
create or replace function public.odeme_kilidi_al(p_user uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  j uuid := gen_random_uuid();
begin
  insert into public.odeme_kilitleri as k (user_id, jeton, zaman) values (p_user, j, now())
  on conflict (user_id) do update set jeton = excluded.jeton, zaman = now()
    where k.zaman < now() - interval '30 seconds';
  if found then return j; end if;
  return null;
end;
$$;

-- Kilit hâlâ bu jetonda mı? Öyleyse süresini yeniler (true); süresi dolup başkasına geçtiyse false.
-- /api/odeme ödeme sayfasını açmadan önce ve açtıktan sonra sorar; kilidi kaybeden istek kendi
-- sayfasını kapatır, böylece yavaş kalan istek yeni sahibin yanında ikinci sayfa bırakamaz.
create or replace function public.odeme_kilidi_tut(p_user uuid, p_jeton uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.odeme_kilitleri set zaman = now() where user_id = p_user and jeton = p_jeton;
  return found;
end;
$$;

-- Sadece kendi jetonuyla bırakır (süresi dolup başkasına geçmiş kilide dokunmaz).
create or replace function public.odeme_kilidi_birak(p_user uuid, p_jeton uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.odeme_kilitleri where user_id = p_user and jeton = p_jeton;
$$;

-- Webhook'un abonelik yazımı. Kilit satırı aynı işlemde kilitlenip jeton doğrulanır: süresi dolup başka
-- isteğe geçmiş jetonla gelen (gecikmiş) yazı reddedilir ('kilit_kaybedildi'), böylece eski bir durum
-- (active) yenisinin (canceled) üstüne yazılamaz.
create or replace function public.abonelik_yaz(p_user uuid, p_jeton uuid, p_satir jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform 1 from public.odeme_kilitleri where user_id = p_user and jeton = p_jeton for update;
  if not found then raise exception 'kilit_kaybedildi'; end if;
  insert into public.abonelikler as a (user_id, bitis, stripe_musteri, stripe_abonelik, plan, donem, durum, yenilenecek, guncelleme)
  values (
    p_user, (p_satir->>'bitis')::timestamptz, p_satir->>'stripe_musteri', p_satir->>'stripe_abonelik',
    p_satir->>'plan', p_satir->>'donem', p_satir->>'durum', (p_satir->>'yenilenecek')::boolean, now()
  )
  on conflict (user_id) do update set
    bitis = excluded.bitis, stripe_musteri = excluded.stripe_musteri, stripe_abonelik = excluded.stripe_abonelik,
    plan = excluded.plan, donem = excluded.donem, durum = excluded.durum, yenilenecek = excluded.yenilenecek,
    guncelleme = excluded.guncelleme;
end;
$$;

revoke all on function public.odeme_kilidi_al(uuid), public.odeme_kilidi_tut(uuid, uuid), public.odeme_kilidi_birak(uuid, uuid), public.abonelik_yaz(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.odeme_kilidi_al(uuid), public.odeme_kilidi_tut(uuid, uuid), public.odeme_kilidi_birak(uuid, uuid), public.abonelik_yaz(uuid, uuid, jsonb) to service_role;

-- ============ 6) Lisans kodları: kaldırıldı ============
-- Görev 80'deki tek kullanımlık lisans kodu sistemi kullanıcı kararıyla (21 Kasım) kaldırıldı: lisans kartla ödemeyle
-- (iyzico) kendiliğinden ya da elle (CLAUDE.md > Lisans) açılır. Daha önce kurulmuşsa tablolar ve fonksiyonlar silinir.
drop function if exists public.lisans_kodu_kullan(text);
drop function if exists public.lisans_kod_listesi();
drop function if exists public.lisans_kodu_iptal(text);
drop table if exists public.lisans_kod_denemeleri;
drop table if exists public.lisans_kodlari;

-- ============ 7) Kartla ödeme (iyzico) ============
-- Akış: uygulama odeme-baslat'ı çağırır (Edge Function, kullanıcının oturumuyla) > sipariş 'bekliyor' yazılır, iyzico ödeme
-- sayfası açılır > müşteri öder > iyzico tarayıcıyı odeme-donus'a gönderir (ve iyzico-bildirim'e haber verir) > fonksiyon
-- sonucu gizli anahtarla iyzico'dan yeniden okur, tutar/para/sepet tutarsa odeme_tamamla > lisans_uzat lisansı açar.
-- Fiyat sadece sunucuda (supabase/functions/_shared/iyzico.ts; app/lib/paket.ts LISANS ile aynı). Kart bilgisi hiç gelmez.
-- fatura: { ad, telefon, il, adres, vergi_dairesi?, vergi_no? } (e-Arşiv fatura için; TC kimlik alınmaz).
-- onaylar: { on_bilgilendirme: zaman, isletme: zaman, dil } (ödeme sayfasındaki iki onay kutusu).
-- Lisansı uzatır (iç fonksiyon; kartla ödeme çağırır, uygulama doğrudan çağıramaz).
-- Abonelik satırını kilitler. Süresiz lisans (bitiş >= 2099-01-01) varsa hiçbir şey değişmez: {ok:false, hata:'zaten_suresiz'}.
-- Erken yenileme kalan günleri korur (bitiş = max(şimdiki bitiş, şimdi) + 1 ay / 1 yıl). Süresiz: 2099-12-31.
-- plan boş kalır (ekip_acik boş planı Firma sayar). Dönüş: {ok:true, donem, bitis}.
create or replace function public.lisans_uzat(p_user uuid, p_donem text, p_not text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_bitis timestamptz;
  v_yeni timestamptz;
begin
  if p_user is null then raise exception 'kullanici'; end if;
  if p_donem is null or p_donem not in ('aylik', 'yillik', 'suresiz') then raise exception 'donem'; end if;
  select a.bitis into v_bitis from public.abonelikler a where a.user_id = p_user for update;
  if v_bitis >= '2099-01-01'::timestamptz then
    return jsonb_build_object('ok', false, 'hata', 'zaten_suresiz');
  end if;
  v_yeni := case p_donem
    when 'suresiz' then '2099-12-31'::timestamptz
    when 'yillik' then greatest(coalesce(v_bitis, now()), now()) + interval '1 year'
    else greatest(coalesce(v_bitis, now()), now()) + interval '1 month'
  end;
  insert into public.abonelikler (user_id, bitis, donem, not_)
  values (p_user, v_yeni, p_donem, p_not)
  on conflict (user_id) do update set bitis = excluded.bitis, donem = excluded.donem, not_ = excluded.not_, guncelleme = now();
  return jsonb_build_object('ok', true, 'donem', p_donem, 'bitis', v_yeni);
end;
$$;
revoke all on function public.lisans_uzat(uuid, text, text) from public, anon, authenticated;
grant execute on function public.lisans_uzat(uuid, text, text) to service_role;

create table if not exists public.odemeler (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  donem text not null check (donem in ('aylik', 'yillik', 'suresiz')),
  tutar numeric(10, 2) not null,
  para text not null default 'TRY',
  durum text not null default 'bekliyor' check (durum in ('bekliyor', 'odendi', 'basarisiz', 'iade')),
  donus text not null default 'web' check (donus in ('web', 'apk')),
  iyzico_token text unique,
  iyzico_odeme_id text,
  fatura jsonb not null,
  onaylar jsonb not null,
  olusturma timestamptz not null default now(),
  odeme_zamani timestamptz,
  fatura_kesildi boolean not null default false,
  hata text
);
create index if not exists odemeler_kullanici on public.odemeler (user_id, olusturma desc);

alter table public.odemeler enable row level security;
-- Kullanıcı sadece kendi siparişlerini okur; yazma sadece Edge Functions'ta (service_role). Silme yok (hesap silinince gider).
revoke all on table public.odemeler from anon, authenticated, service_role;
grant select on table public.odemeler to authenticated;
grant select, insert, update on table public.odemeler to service_role;
drop policy if exists "kendi odemelerini gorur" on public.odemeler;
create policy "kendi odemelerini gorur" on public.odemeler for select to authenticated
  using (user_id = (select auth.uid()));

-- Ödeme iyzico'dan doğrulandıktan sonra (Edge Function, service_role). Aynı sipariş ikinci kez gelirse (dönüş + bildirim +
-- durum sorgusu) lisans bir daha uzatılmaz: {ok:true, tekrar:true}. Süresiz lisansı zaten olan müşteri ödediyse sipariş yine
-- 'odendi' olur, hata 'zaten_suresiz' yazılır (sahip iade eder) ve o sonuç döner.
create or replace function public.odeme_tamamla(p_odeme uuid, p_iyzico_odeme_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o public.odemeler%rowtype;
  v_sonuc jsonb;
begin
  select * into o from public.odemeler where id = p_odeme for update;
  if not found then return jsonb_build_object('ok', false, 'hata', 'yok'); end if;
  if o.durum = 'odendi' then return jsonb_build_object('ok', true, 'tekrar', true); end if;
  if o.durum = 'iade' then return jsonb_build_object('ok', false, 'hata', 'iade'); end if;
  v_sonuc := public.lisans_uzat(o.user_id, o.donem, 'iyzico ödeme');
  update public.odemeler set
    durum = 'odendi',
    odeme_zamani = now(),
    iyzico_odeme_id = p_iyzico_odeme_id,
    hata = case when coalesce((v_sonuc ->> 'ok')::boolean, false) then null else left(v_sonuc ->> 'hata', 200) end
  where id = o.id;
  return v_sonuc;
end;
$$;

-- Sahibin listesi (../fixnote-kontrol/odeme-liste.cjs): ödenmiş siparişler, e-posta ve fatura bilgisiyle, en yeni önce.
-- Varsayılan: faturası henüz kesilmemiş olanlar; p_hepsi: ödenen ve iade edilen hepsi.
create or replace function public.odeme_listesi(p_hepsi boolean default false)
returns table (id uuid, olusturma timestamptz, odeme_zamani timestamptz, eposta text, donem text, tutar numeric, para text,
  durum text, fatura jsonb, fatura_kesildi boolean, hata text, iyzico_odeme_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.olusturma, o.odeme_zamani, u.email::text, o.donem, o.tutar, o.para, o.durum, o.fatura, o.fatura_kesildi, o.hata, o.iyzico_odeme_id
  from public.odemeler o
  left join auth.users u on u.id = o.user_id
  where case when p_hepsi then o.durum in ('odendi', 'iade') else o.durum = 'odendi' and not o.fatura_kesildi end
  order by coalesce(o.odeme_zamani, o.olusturma) desc;
$$;

-- Sahip e-Arşiv faturayı kesince işaretler (odeme-fatura.cjs). Dönüş: tamam | odenmedi | yok.
create or replace function public.odeme_fatura_kesildi(p_odeme uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o public.odemeler%rowtype;
begin
  select * into o from public.odemeler where id = p_odeme for update;
  if not found then return 'yok'; end if;
  if o.durum not in ('odendi', 'iade') then return 'odenmedi'; end if;
  update public.odemeler set fatura_kesildi = true where id = o.id;
  return 'tamam';
end;
$$;

-- İade (odeme-iade.cjs; para iyzico panelinden ayrıca iade edilir): sipariş 'iade' olur, lisans geri alınır.
-- Aylık/yıllık: bitişten dönem düşülür (şimdiden geriye gitmez); süresiz: bitiş = şimdi. Ödeme lisansı uzatmamışsa
-- (hata 'zaten_suresiz') lisansa dokunulmaz. Dönüş: yeni bitiş (abonelik satırı yoksa null).
-- Hata: 'yok', 'odenmedi', 'zaten_iade'.
create or replace function public.odeme_iade(p_odeme uuid)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o public.odemeler%rowtype;
  v_bitis timestamptz;
  v_yeni timestamptz;
begin
  select * into o from public.odemeler where id = p_odeme for update;
  if not found then raise exception 'yok'; end if;
  if o.durum = 'iade' then raise exception 'zaten_iade'; end if;
  if o.durum <> 'odendi' then raise exception 'odenmedi'; end if;
  select a.bitis into v_bitis from public.abonelikler a where a.user_id = o.user_id for update;
  if o.hata = 'zaten_suresiz' or v_bitis is null then
    v_yeni := v_bitis;
  else
    v_yeni := case o.donem
      when 'suresiz' then now()
      when 'yillik' then greatest(v_bitis - interval '1 year', now())
      else greatest(v_bitis - interval '1 month', now())
    end;
    update public.abonelikler set bitis = v_yeni, not_ = 'iyzico iade', guncelleme = now() where user_id = o.user_id;
  end if;
  update public.odemeler set durum = 'iade' where id = o.id;
  return v_yeni;
end;
$$;

revoke all on function public.odeme_tamamla(uuid, text), public.odeme_listesi(boolean), public.odeme_fatura_kesildi(uuid),
  public.odeme_iade(uuid) from public, anon, authenticated;
grant execute on function public.odeme_tamamla(uuid, text), public.odeme_listesi(boolean), public.odeme_fatura_kesildi(uuid),
  public.odeme_iade(uuid) to service_role;

-- ============ 8) Otomatik e-postalar (Brevo) ============
-- Görev 82. Zamanlayıcı (pg_cron, 5 dakikada bir) Edge Function eposta-zamanlayici'yi çağırır (pg_net). Fonksiyon
-- eposta_adaylari ile kime hangi e-postanın gideceğini alır, önce eposta_gonderimleri'ne satır yazarak e-postayı "kapar"
-- (aynı e-posta iki kez gitmez), sonra Brevo ile gönderir; gönderilemezse satırı siler, sonraki turda yeniden dener.
-- Türler: hos_geldin (kayıttan 10 dakika sonra, ilk 2 gün içinde), deneme_yarin (2. gün, lisans yoksa), deneme_bitti
-- (3. günden sonra, hiç lisans almamışsa). Teknisyen, demo hesabı ve test adresleri (@example.com, +fxtest) hiç almaz.
-- Fonksiyonun EPOSTA_BASLANGIC sırrı yoksa hiç e-posta gitmez; sadece o tarihten sonra açılan hesaplar alır.
-- Zamanlayıcının gizli başlığı Vault'ta (eposta_cron_gizli); bu bölüm ilk çalışmada kendisi rastgele üretir, kimse görmez.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.eposta_gonderimleri (
  user_id uuid not null references auth.users (id) on delete cascade,
  tur text not null check (tur in ('hos_geldin', 'deneme_yarin', 'deneme_bitti')),
  gonderildi timestamptz not null default now(),
  mesaj_id text,
  primary key (user_id, tur)
);
create index if not exists eposta_gonderimleri_gonderildi on public.eposta_gonderimleri (gonderildi);
alter table public.eposta_gonderimleri enable row level security;
-- Politika yok: uygulama (anon, authenticated) hiç erişemez; sadece sunucu (service_role).
revoke all on table public.eposta_gonderimleri from public, anon, authenticated;
grant select, insert, update, delete on table public.eposta_gonderimleri to service_role;

-- Gönderilecek e-postalar. p_simdi sadece testler içindir (zamanı ileri alarak denemek); zamanlayıcı göndermez.
-- "Lisanslı" = abonelikler.bitis > şimdi (süresiz 2099-12-31 dahil). deneme_bitti, lisansı sonradan biten hesaba
-- "denemen bitti" demesin diye sadece hiç abonelik satırı olmayan hesaba gider.
create or replace function public.eposta_adaylari(p_baslangic timestamptz, p_limit integer default 50, p_simdi timestamptz default now())
returns table (user_id uuid, email text, dil text, tur text)
language sql
stable
security definer
set search_path = ''
as $$
  with h as (
    select u.id, u.email::text as email, u.created_at,
           case when u.raw_user_meta_data->>'dil' = 'en' then 'en' else 'tr' end as dil,
           exists (select 1 from public.abonelikler a where a.user_id = u.id and a.bitis > p_simdi) as lisansli,
           exists (select 1 from public.abonelikler a where a.user_id = u.id) as abonelik_satiri
    from auth.users u
    where p_baslangic is not null
      and u.created_at >= p_baslangic
      and coalesce(u.email, '') <> ''
      and u.email not ilike '%@example.com'
      and u.email not ilike '%+fxtest%'
      and lower(u.email) <> 'demo@motiqai.com'
      and not exists (select 1 from public.ekip_uyeleri e where e.user_id = u.id)
  ), a as (
    select h.id, h.email, h.dil, 'hos_geldin'::text as tur, h.created_at, 1 as sira
      from h where p_simdi >= h.created_at + interval '10 minutes' and p_simdi < h.created_at + interval '2 days'
    union all
    select h.id, h.email, h.dil, 'deneme_yarin', h.created_at, 2
      from h where p_simdi >= h.created_at + interval '2 days' and p_simdi < h.created_at + interval '3 days' and not h.lisansli
    union all
    select h.id, h.email, h.dil, 'deneme_bitti', h.created_at, 3
      from h where p_simdi >= h.created_at + interval '3 days' and not h.abonelik_satiri
  )
  select a.id, a.email, a.dil, a.tur
  from a
  where not exists (select 1 from public.eposta_gonderimleri g where g.user_id = a.id and g.tur = a.tur)
  order by a.created_at, a.sira
  limit greatest(least(coalesce(p_limit, 50), 500), 0);
$$;
revoke all on function public.eposta_adaylari(timestamptz, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.eposta_adaylari(timestamptz, integer, timestamptz) to service_role;

-- Bugün (İstanbul saatiyle) gönderilen e-posta sayısı. Brevo ücretsiz planı günde 300; fonksiyon 250'de durur.
create or replace function public.eposta_bugun()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.eposta_gonderimleri
  where gonderildi >= (date_trunc('day', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul');
$$;
revoke all on function public.eposta_bugun() from public, anon, authenticated;
grant execute on function public.eposta_bugun() to service_role;

-- Zamanlayıcının gizli başlığı: yoksa rastgele üretilir (64 karakter), Vault'ta şifreli durur.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'eposta_cron_gizli') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'eposta_cron_gizli',
      'eposta-zamanlayici: pg_cron isteğinin x-cron-gizli başlığı');
  end if;
end $$;

-- Edge Function başlığı bununla doğrular (değer hiçbir yere dönmez, sadece doğru / yanlış).
create or replace function public.eposta_cron_dogrula(p_deger text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(length(p_deger), 0) >= 32 and exists (
    select 1 from vault.decrypted_secrets s where s.name = 'eposta_cron_gizli' and s.decrypted_secret = p_deger
  );
$$;
revoke all on function public.eposta_cron_dogrula(text) from public, anon, authenticated;
grant execute on function public.eposta_cron_dogrula(text) to service_role;

-- Zamanlayıcı: 5 dakikada bir. Aynı adda iş varsa önce kaldırılır.
select cron.unschedule(jobid) from cron.job where jobname = 'eposta-zamanlayici';
select cron.schedule('eposta-zamanlayici', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://wpvivfwzqrkgghqgqhig.supabase.co/functions/v1/eposta-zamanlayici',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-gizli', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'eposta_cron_gizli'), '')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$cron$);
