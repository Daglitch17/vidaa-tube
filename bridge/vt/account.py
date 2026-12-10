"""Signing in to YouTube with a code, as YouTube's TV app does (OAuth device flow), after Playtube's Auth/Account.

The TV shows a code; you type it at youtube.com/activate on your phone. The refresh token is kept by the bridge
(cuenta.json on the Raspberry, readable only by its user), never on the TV; the access token stays in memory and is renewed when it
expires or YouTube refuses it.
"""

import json
import os
import threading
import time
import urllib.parse
import uuid

from .innertube import YTError
from .net import NetworkError

# YouTube's TV app (public values, the ones Playtube uses)
CLIENT_ID = "861556708454-d6dlm3lh05idd8npek18k6be8ba3oc68.apps.googleusercontent.com"
CLIENT_SECRET = "SboVhoG9s0rNafixCSGGKXAT"
SCOPE = "http://gdata.youtube.com https://www.googleapis.com/auth/youtube"
TV_UA = "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version"


class Account(object):
    def __init__(self, upstream, path, youtube="https://www.youtube.com", revoke="https://oauth2.googleapis.com",
                 log=print):
        self.net = upstream
        self.path = path
        self.youtube, self.revoke_host = youtube, revoke
        self.log = log
        self._lock = threading.Lock()
        self._renew = threading.Lock()
        self.refresh_token = ""
        self.name = ""
        self._access = ""
        self._expires = 0
        self._pending = None
        self.load()

    # -- the file ----------------------------------------------------------------------------------------------

    def load(self):
        if not self.path:
            return
        try:
            with open(self.path, encoding="utf-8") as fh:
                doc = json.load(fh)
            self.refresh_token = doc.get("refresh_token") or ""
            self.name = doc.get("name") or ""
        except (OSError, ValueError):
            pass

    def _save(self):
        if not self.path:
            return
        folder = os.path.dirname(self.path)
        if folder:
            os.makedirs(folder, exist_ok=True)
        tmp = self.path + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump({"refresh_token": self.refresh_token, "name": self.name}, fh)
        os.replace(tmp, self.path)

    def signed_in(self):
        return bool(self.refresh_token)

    def status(self):
        return {"signedIn": self.signed_in(), "name": self.name}

    # -- OAuth -------------------------------------------------------------------------------------------------

    def _send(self, path, fields):
        try:
            reply = self.net.request("POST", self.youtube + path,
                                     {"Content-Type": "application/json", "User-Agent": TV_UA}, json.dumps(fields))
        except NetworkError as err:
            raise YTError("network", "inicio de sesión: %s" % err)
        if reply.status >= 500:
            raise YTError("bad", "inicio de sesión: HTTP %d" % reply.status)
        try:
            return json.loads(reply.text())
        except ValueError:
            raise YTError("bad", "inicio de sesión: respuesta no válida")

    def start(self):
        doc = self._send("/o/oauth2/device/code", {"client_id": CLIENT_ID, "scope": SCOPE,
                                                   "device_id": str(uuid.uuid4()), "device_model": "ytlr::"})
        code, user = doc.get("device_code"), doc.get("user_code")
        if not code or not user:
            raise YTError("bad", "YouTube no dio un código")
        interval = min(max(int(doc.get("interval") or 5), 1), 60)
        expires = min(max(int(doc.get("expires_in") or 1800), 1), 86400)
        with self._lock:
            self._pending = {"device": code, "expires": time.time() + expires, "interval": interval}
        return {"userCode": user, "url": doc.get("verification_url") or doc.get("verification_uri") or
                "https://www.youtube.com/activate", "interval": interval, "expiresIn": expires}

    def poll(self, name_of):
        """'pending', 'done' or 'expired'. name_of(access_token) -> the account's name."""
        with self._lock:
            pending = self._pending
        if not pending:
            return {"state": "done" if self.signed_in() else "none", "name": self.name}
        if time.time() > pending["expires"]:
            with self._lock:
                self._pending = None
            return {"state": "expired"}
        doc = self._send("/o/oauth2/token", {"client_id": CLIENT_ID, "client_secret": CLIENT_SECRET,
                                             "code": pending["device"],
                                             "grant_type": "http://oauth.net/grant_type/device/1.0"})
        error = doc.get("error")
        if error in ("authorization_pending", "slow_down"):
            return {"state": "pending"}
        if error:
            with self._lock:
                self._pending = None
            return {"state": "expired", "error": error}
        access = doc.get("access_token")
        if not access:
            raise YTError("bad", "YouTube no dio un token")
        with self._lock:
            self._pending = None
            self.refresh_token = doc.get("refresh_token") or self.refresh_token
            self._access = access
            self._expires = time.time() + int(doc.get("expires_in") or 3600) - 60
        try:
            self.name = name_of(access) or ""
        except YTError as err:
            self.log("cuenta: sin nombre (%s)" % err.message)
        with self._lock:
            self._save()
        self.log("cuenta: sesión iniciada%s" % (" como " + self.name if self.name else ""))
        return {"state": "done", "name": self.name}

    def access_token(self):
        with self._lock:
            if self._access and time.time() < self._expires:
                return self._access
            refresh = self.refresh_token
        if not refresh:
            raise YTError("login", "Inicia sesión en Ajustes para usar tu cuenta")
        with self._renew:
            with self._lock:
                if self._access and time.time() < self._expires:
                    return self._access
            doc = self._send("/o/oauth2/token", {"client_id": CLIENT_ID, "client_secret": CLIENT_SECRET,
                                                 "refresh_token": refresh, "grant_type": "refresh_token"})
            if doc.get("error") in ("invalid_grant", "unauthorized_client"):
                self.log("cuenta: YouTube revocó el acceso; sesión cerrada")
                self.forget()
                raise YTError("login", "La sesión de YouTube expiró: vuelve a iniciar sesión")
            access = doc.get("access_token")
            if not access:
                raise YTError("bad", "no se pudo renovar la sesión (%s)" % (doc.get("error") or "?"))
            with self._lock:
                self._access = access
                self._expires = time.time() + int(doc.get("expires_in") or 3600) - 60
            return access

    def with_token(self, call):
        """call(token); when YouTube refuses the token, renews it and tries once more."""
        token = self.access_token()
        try:
            return call(token)
        except YTError as err:
            if err.kind != "auth":
                raise
            with self._lock:
                if self._access == token:
                    self._access = ""
            return call(self.access_token())

    def forget(self):
        with self._lock:
            token = self.refresh_token
            self.refresh_token = self.name = self._access = ""
            self._expires = 0
            self._pending = None
        try:
            if self.path and os.path.exists(self.path):
                os.remove(self.path)
        except OSError:
            pass
        return token

    def sign_out(self):
        token = self.forget()
        if token:
            try:
                self.net.request("POST", self.revoke_host + "/revoke",
                                 {"Content-Type": "application/x-www-form-urlencoded", "User-Agent": TV_UA},
                                 "token=" + urllib.parse.quote(token), timeout=10)
            except NetworkError:
                pass
