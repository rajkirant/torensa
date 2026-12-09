"""Keep Supabase's Data API out of Django's tables.

The database is hosted on Supabase, which also serves every table in the
``public`` schema over its REST Data API to the ``anon`` and ``authenticated``
roles. Torensa never uses that API: all access goes through Django. Unless a
table has row level security (RLS) turned on, anyone holding the project's
anon key could read or change it through the API, including ``auth_user``
and ``django_session``. Supabase's Security Advisor reports these as
"RLS disabled in public".

Turning RLS on with no policies blocks the API roles completely. Django is
not affected: it connects as the role that created the tables, and a table's
owner bypasses RLS unless it is forced.

This runs after every ``migrate`` (the deploy runs one), so tables that new
migrations add are covered too. It only touches tables the current role owns,
since only the owner may change RLS and only the owner is guaranteed to
bypass it.
"""

from django.db import DatabaseError, connections, transaction

_TABLES_WITHOUT_RLS = """
    SELECT c.relname, pg_get_userbyid(c.relowner) = current_user AS owned
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
    ORDER BY c.relname
"""


def enable_rls_on_public_tables(using="default", stdout=None):
    """Enable RLS on every table in ``public`` that this role owns.

    Returns the names of the tables it changed. Does nothing on databases
    other than PostgreSQL, such as the SQLite database the tests use.
    """
    connection = connections[using]
    if connection.vendor != "postgresql":
        return []

    enabled, failed = [], []
    with connection.cursor() as cursor:
        cursor.execute(_TABLES_WITHOUT_RLS)
        rows = cursor.fetchall()
        owned = [name for name, is_owner in rows if is_owner]
        not_owned = [name for name, is_owner in rows if not is_owner]
        for name in owned:
            # One table failing must not fail the migrate (and the deploy).
            try:
                with transaction.atomic(using=using), connection.cursor() as alter:
                    alter.execute(
                        f"ALTER TABLE public.{connection.ops.quote_name(name)} "
                        "ENABLE ROW LEVEL SECURITY"
                    )
                enabled.append(name)
            except DatabaseError as exc:
                failed.append(f"{name} ({exc.__class__.__name__})")

    if stdout is not None:
        if enabled:
            stdout.write(
                f"Row level security enabled on {len(enabled)} table(s): "
                f"{', '.join(enabled)}\n"
            )
        elif not failed:
            stdout.write("Row level security: every table this role owns already has it.\n")
        if failed:
            stdout.write(f"Row level security could NOT be enabled on: {', '.join(failed)}\n")
        if not_owned:
            stdout.write(
                "Row level security NOT enabled on tables owned by another role: "
                f"{', '.join(not_owned)}\n"
            )
    return enabled


def enable_rls_after_migrate(sender, using="default", stdout=None, **kwargs):
    enable_rls_on_public_tables(using=using, stdout=stdout)
