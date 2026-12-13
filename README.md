# 우리집 와인 셀러

부부가 함께 보고 편집하는 와인 목록 웹페이지입니다. 데이터는 Supabase에 저장됩니다.

- 와인 정보: 품종, 생산자, 빈티지, 산지, 종류, 보유 수량
- 구매 정보: 구매처, 구매가격, 구매일
- 맛의 특징: 바디·산도·타닌·당도(1–5), 테이스팅 노트
- 추천 페어링, 시음 적기(시작–끝 연도)와 시음 적기 타임라인
- 검색, 종류·상태별 보기, 정렬, "한 병 마셨어요" 버튼
- 한 사람이 고치면 다른 사람 화면에도 실시간 반영

## Supabase 설정 (처음 한 번)

1. `supabase/schema.sql` 맨 아래의 두 이메일을 본인과 남편의 로그인 이메일로 바꿉니다.
2. Supabase 대시보드 → **SQL Editor**에 파일 전체를 붙여 넣고 **Run** 합니다.
3. **Authentication → Users → Add user → Create new user**에서 두 사람의 계정을 만듭니다.
   이메일과 비밀번호를 넣고 **Auto Confirm User**를 켜세요.
4. (권장) **Authentication → Sign In / Providers**에서 **Allow new users to sign up**을 끕니다.

### 라벨 사진 자동 입력 · 마신 와인 기록 (추가 설정)

1. SQL Editor에서 `supabase/002_tastings_labels.sql`을 실행합니다.
2. [Anthropic Console](https://console.anthropic.com)에서 API 키를 만들고 크레딧을 충전합니다.
3. Supabase 대시보드 → **Edge Functions → Secrets**에 `ANTHROPIC_API_KEY`라는 이름으로 키를 저장합니다.
4. **Edge Functions → Deploy a new function → Via Editor**에서 이름을 `analyze-label`로 하고
   `supabase/functions/analyze-label/index.ts` 내용을 붙여 넣은 뒤 **Deploy** 합니다.

라벨 한 장 분석에 Claude Opus 5.5를 쓰며, 비용은 대략 한 장에 수십 원 정도입니다.

로그인했더라도 `cellar_members` 표에 이메일이 없는 계정은 와인 목록을 읽거나 고칠 수 없습니다.
멤버를 추가하려면 SQL Editor에서 다음을 실행하세요.

```sql
insert into public.cellar_members (email) values ('someone@example.com');
```

## 파일

- `index.html`: 웹페이지 전체 (Supabase 연결 정보 포함. publishable 키는 브라우저용 공개 키입니다.)
- `supabase/schema.sql`: 테이블, 보안 정책(RLS), 실시간 설정
