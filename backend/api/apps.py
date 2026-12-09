import re

from django.apps import AppConfig

_PUBLIC_CHATBOT_PATH = re.compile(r"^/api/chatbots/[^/]+/public/")


class ApiConfig(AppConfig):
    name = 'api'

    def ready(self):
        from corsheaders.signals import check_request_enabled
        from django.db.models.signals import post_migrate

        from .db_security import enable_rls_after_migrate

        # Lock Supabase's Data API out of every table after each migrate.
        post_migrate.connect(
            enable_rls_after_migrate,
            sender=self,
            dispatch_uid="api.enable_rls_after_migrate",
        )

        def allow_public_chatbot_cors(sender, request, **kwargs):
            """Allow any origin on public chatbot paths so they can be embedded externally."""
            return bool(_PUBLIC_CHATBOT_PATH.match(request.path_info))

        check_request_enabled.connect(allow_public_chatbot_cors)
