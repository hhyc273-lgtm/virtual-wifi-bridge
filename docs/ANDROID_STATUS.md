# Android implementation status

The initial Android application module and Arabic Compose screen are now in the repository.

Implemented:
- Android application module configuration.
- RTL-friendly Arabic starting screen.
- System file picker integration.
- Android Internet permission.
- GitHub Actions workflow that attempts a debug APK build.

Not implemented yet:
- WebRTC peer connection and ICE negotiation.
- Worker API integration from Android.
- File chunking, integrity verification and resume.
- Background transfer lifecycle.
- Android VPN/TUN service.

The UI deliberately keeps connection actions inactive until the network protocol is connected and tested. It must not pretend to transfer files or display invented speed values.
