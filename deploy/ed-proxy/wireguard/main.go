// Tunnel WireGuard en espace utilisateur, lancé par tunnel.mjs : ni droits root, ni interface réseau.
// Première ligne de stdin = configuration JSON ; ensuite stdin/stdout sont le flux TCP vers `target`.
// Le TLS est fait par Node : ce programme ne voit que des données chiffrées et n'écrit aucun secret.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/netip"
	"os"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

type config struct {
	Addresses []netip.Addr `json:"addresses"`
	MTU       int          `json:"mtu"`
	// Configuration au format UAPI de WireGuard (clés en hexadécimal).
	UAPI   string         `json:"uapi"`
	Target netip.AddrPort `json:"target"`
}

func run() error {
	stdin := bufio.NewReader(os.Stdin)
	line, err := stdin.ReadBytes('\n')
	if err != nil {
		return errors.New("configuration absente")
	}
	var cfg config
	if json.Unmarshal(line, &cfg) != nil {
		return errors.New("configuration illisible")
	}

	tun, network, err := netstack.CreateNetTUN(cfg.Addresses, nil, cfg.MTU)
	if err != nil {
		return errors.New("interface refusée")
	}
	dev := device.NewDevice(tun, conn.NewDefaultBind(), device.NewLogger(device.LogLevelSilent, ""))
	defer dev.Close()
	// L'erreur d'origine peut citer la configuration : elle n'est pas reprise.
	if dev.IpcSet(cfg.UAPI) != nil {
		return errors.New("configuration refusée")
	}
	if dev.Up() != nil {
		return errors.New("tunnel impossible à démarrer")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	remote, err := network.DialContextTCPAddrPort(ctx, cfg.Target)
	if err != nil {
		return errors.New("aucune réponse à travers le tunnel")
	}
	defer remote.Close()

	// Node arrête le programme en fermant stdin ou en le tuant.
	done := make(chan struct{}, 2)
	go func() { io.Copy(remote, stdin); done <- struct{}{} }()
	go func() { io.Copy(os.Stdout, remote); done <- struct{}{} }()
	<-done
	return nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
