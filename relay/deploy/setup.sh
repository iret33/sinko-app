#!/usr/bin/env bash
# Sinko's relay on a fresh Ubuntu VPS (26.04): run as root, once, from relay/deploy/deploy.sh. Updates, automatic security updates, a firewall
# (SSH, HTTP for the certificate, HTTPS), Node and Caddy from Ubuntu, a system user for the relay. Safe to run again.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get -y -qq -o Dpkg::Options::=--force-confold upgrade
apt-get -y -qq install nodejs caddy ufw unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

id sinko-relay >/dev/null 2>&1 || useradd --system --home /opt/sinko-relay --shell /usr/sbin/nologin sinko-relay
install -d -o root -g root -m 755 /opt/sinko-relay
echo "node $(node --version), $(caddy version | cut -d' ' -f1), ufw: $(ufw status | head -1)"
