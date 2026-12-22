from django.urls import path

from .views.tool_chat_views import tool_chat_view
from .views.cron_ai_views import cron_ai_view
from .views.image_generate_views import image_generate_view
from .views.transcribe_views import transcribe_view
from .views.ai_humaniser_views import ai_humaniser_view
from .views.cover_letter_views import cover_letter_tailor_view, cover_letter_update_view
from .views.scam_detector_views import scam_detector_view
from .views.scam_trends_views import (
    scam_trend_week_view,
    scam_trend_weeks_view,
    scam_trends_view,
)
from .views.birthday_cake_views import birthday_cake_view
from .views.cloudflare_ai_views import describe_image_view, subtitles_view, translate_view
from .views.festival_greeting_views import (
    festival_greeting_view,
    festival_options_view,
    festival_template_view,
)

urlpatterns = [
    path("tool-chat/", tool_chat_view),
    path("cron-ai/", cron_ai_view),
    path("image-generate/", image_generate_view),
    path("transcribe/", transcribe_view),
    path("humanise/", ai_humaniser_view),
    path("cover-letter-update/", cover_letter_update_view),
    path("cover-letter-tailor/", cover_letter_tailor_view),
    path("scam-detector/", scam_detector_view),
    path("scam-trends/", scam_trends_view),
    path("scam-trends/weeks/", scam_trend_weeks_view),
    path("scam-trends/weeks/<str:week>/", scam_trend_week_view),
    path("birthday-cake/", birthday_cake_view),
    path("subtitles/", subtitles_view),
    path("translate/", translate_view),
    path("describe-image/", describe_image_view),
    path("festival-greeting/", festival_greeting_view),
    path("festival-greeting/options/", festival_options_view),
    path("festival-greeting/template/<str:festival>/", festival_template_view),
]
