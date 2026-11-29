"""Exercise concurrent allocations against the disposable Supabase test container."""

import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

PSQL = [
    "docker", "exec", "-i", "supabase_db_maithri", "psql",
    "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-qXAt",
]
USERS = [f"20000000-0000-4000-8000-{number:012d}" for number in range(1, 5)]
DAY = "2099-02-01"


def query(sql, timeout=20):
    result = subprocess.run(
        PSQL, input=sql, capture_output=True, text=True, timeout=timeout, check=False
    )
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return result.stdout.strip()


def allocate(viewer, partner):
    return f"""
      select id from public.allocate_daily_picks(
        '{viewer}', date '{DAY}', 1,
        jsonb_build_array(jsonb_build_object('partner_id', '{partner}', 'score', 90)));
    """


def wait_for_holder():
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        sleeping = query("""
          select count(*) from pg_stat_activity
          where application_name = 'maithri_daily_pick_test_holder'
            and wait_event = 'PgSleep';
        """)
        if sleeping == "1":
            return
        time.sleep(0.1)
    raise RuntimeError("The first allocation did not reach its transaction hold.")


def run():
    first, second, third, fourth = USERS
    ids = ", ".join(f"'{user}'" for user in USERS)
    query(f"""
      begin;
      insert into auth.users (id, email)
        select id, id || '@example.com' from unnest(array[{ids}]::uuid[]) as ids(id);
      insert into public.profiles (id, full_name, age, gender, looking_for, city, dpdp_consent_at)
        select id, 'Concurrency Test', 25, 'man', 'women', 'Bengaluru', now()
        from unnest(array[{ids}]::uuid[]) as ids(id);
      commit;
    """)
    try:
        with ThreadPoolExecutor(max_workers=3) as pool:
            holder = pool.submit(query, f"""
              set application_name = 'maithri_daily_pick_test_holder';
              begin;
              {allocate(first, second)}
              select pg_sleep(8);
              commit;
            """)
            wait_for_holder()
            same_viewer = pool.submit(query, allocate(first, third))
            opposite_viewer = pool.submit(query, allocate(second, first))
            unrelated = query("set statement_timeout = '3s';" + allocate(third, fourth))
            original = holder.result()
            if not unrelated:
                raise AssertionError("The unrelated viewer did not receive a pick.")
            if same_viewer.result() != original:
                raise AssertionError("Concurrent requests exceeded the viewer's cap.")
            if opposite_viewer.result() != original:
                raise AssertionError("Opposite viewers did not reuse the same match.")
            if query("select count(*) from public.matches "
                     f"where user_a in ({ids}) and user_b in ({ids});") != "2":
                raise AssertionError("Concurrent allocations created extra match rows.")
    finally:
        query(f"delete from auth.users where id in ({ids});")


if __name__ == "__main__":
    run()
    print("Concurrent daily-pick checks passed.")
