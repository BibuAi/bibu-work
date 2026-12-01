import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { LoadingScreen } from '@/components/loading-screen';
import { LoginScreen } from '@/components/login-screen';
import { loadTheme, loadWorkOpen } from '@/lib/appearance';
import '@/lib/background';
import { AuthProvider, useAuth } from '@/lib/auth';
import { DataProvider } from '@/lib/data';
import { NavProvider } from '@/lib/nav';

SplashScreen.preventAutoHideAsync();
loadTheme();
loadWorkOpen();

const page = { headerLargeTitle: true, headerTransparent: true, headerBackButtonDisplayMode: 'minimal' as const };
// SwiftUI forms bring their own grouped background, like the main settings screen.
const settingsPage = { ...page, headerTransparent: false };

function Root() {
  const { status } = useAuth();
  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading') return <LoadingScreen />;
  if (status === 'signedOut') return <LoginScreen />;

  return (
    <DataProvider>
      <NavProvider>
        <Stack>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="projects" options={{ ...page, title: 'Bots' }} />
          <Stack.Screen name="inbox" options={{ ...page, title: 'Mitteilungen' }} />
          <Stack.Screen name="account" options={{ ...page, title: 'Einstellungen', headerTransparent: false }} />
          <Stack.Screen name="search" options={{ ...page, title: 'Suche' }} />
          <Stack.Screen name="project/[id]" options={{ ...page, title: '' }} />
          <Stack.Screen name="workflows" options={{ ...page, title: 'Workflows' }} />
          <Stack.Screen name="automations" options={{ ...page, title: 'Automatisierungen' }} />
          <Stack.Screen name="extensions" options={{ ...page, title: 'Erweiterungen' }} />
          <Stack.Screen name="settings/model" options={{ ...settingsPage, title: 'Modell' }} />
          <Stack.Screen name="settings/notifications" options={{ ...settingsPage, title: 'Benachrichtigungen' }} />
          <Stack.Screen name="settings/policy" options={{ ...settingsPage, title: 'Freigaben' }} />
          <Stack.Screen name="settings/memory" options={{ ...settingsPage, title: 'Memory' }} />
          <Stack.Screen name="settings/usage" options={{ ...settingsPage, title: 'Nutzung' }} />
          <Stack.Screen name="settings/admin" options={{ ...settingsPage, title: 'Admin' }} />
          <Stack.Screen name="settings/admin/users" options={{ ...settingsPage, title: 'Nutzer' }} />
          <Stack.Screen name="settings/admin/invites" options={{ ...settingsPage, title: 'Einladungen' }} />
          <Stack.Screen name="settings/admin/models" options={{ ...settingsPage, title: 'Modelle und Monitor' }} />
          <Stack.Screen name="settings/admin/safety" options={{ ...settingsPage, title: 'Sicherheit' }} />
          <Stack.Screen name="settings/admin/audit" options={{ ...settingsPage, title: 'Protokoll' }} />
          <Stack.Screen name="settings/admin/runners" options={{ ...settingsPage, title: 'Runner' }} />
          <Stack.Screen name="settings/admin/instance" options={{ ...settingsPage, title: 'Instanz' }} />
          <Stack.Screen
            name="workflow-run"
            options={{ presentation: 'formSheet', sheetAllowedDetents: [0.6, 1], sheetGrabberVisible: true, title: 'Workflow starten' }}
          />
          <Stack.Screen
            name="project-form"
            options={{ presentation: 'formSheet', sheetAllowedDetents: [1], sheetGrabberVisible: true, title: 'Bot' }}
          />
          <Stack.Screen
            name="worklog"
            options={{ presentation: 'formSheet', sheetAllowedDetents: [0.6, 1], sheetGrabberVisible: true, title: 'Arbeitsprotokoll' }}
          />
          <Stack.Screen
            name="new-chat"
            options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, title: 'Neuer Thread' }}
          />
          <Stack.Screen name="viewer" options={{ presentation: 'fullScreenModal', headerShown: false }} />
        </Stack>
      </NavProvider>
    </DataProvider>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
        <AuthProvider>
          <Root />
        </AuthProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
