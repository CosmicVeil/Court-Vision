"""Sending email through Resend's HTTPS API (https://resend.com/docs/api-reference/emails).

HTTPS rather than SMTP because Render's free web services block outbound SMTP ports.
"""
import os

import requests

from app.config import DEFAULT_EMAIL_FROM

RESEND_URL = 'https://api.resend.com/emails'
TIMEOUT_SECONDS = 10


def _to_console() -> bool:
    """Local development only: printed emails contain live reset links. Opt-in, so a deployment that is
    missing its key can't leak them into its logs."""
    return os.environ.get('EMAIL_TO_CONSOLE') == 'true'


def can_send_email() -> bool:
    return bool(os.environ.get('RESEND_API_KEY')) or _to_console()


def send_email(to: str, subject: str, text: str, html: str) -> None:
    """Send one email. Raises when it can't be handed to Resend."""
    api_key = os.environ.get('RESEND_API_KEY')
    if not api_key:
        if not _to_console():
            raise RuntimeError('RESEND_API_KEY is not set')
        print(f"[email not sent: no RESEND_API_KEY]\nTo: {to}\nSubject: {subject}\n\n{text}", flush=True)
        return
    response = requests.post(
        RESEND_URL,
        headers={'Authorization': f'Bearer {api_key}'},
        json={
            'from': os.environ.get('EMAIL_FROM') or DEFAULT_EMAIL_FROM,
            'to': [to],
            'subject': subject,
            'text': text,
            'html': html,
        },
        timeout=TIMEOUT_SECONDS,
    )
    response.raise_for_status()
