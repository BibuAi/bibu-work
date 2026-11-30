import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { ActivityIndicator, useColorScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { LoginScreen } from '@/components/login-screen';
import { loadTheme } from '@/lib/appearance';
import { AuthProvider, useAuth } from '@/lib/auth';
import { DataProvider } from '@/lib/data';
import { NavProvider } from '@/lib/nav';

SplashScreen.preventAutoHideAsync();
loadTheme();

const page = { headerLargeTitle: true, headerTransparent: true, headerBackButtonDisplayMode: 'minimal' as const };

function Root() {
  const { status } = useAuth();
  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading')
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7C3AED' }}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  if (status === 'signedOut') return <LoginScreen />;

  return (
    <DataProvider>
      <NavProvider>
        <Stack>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="projects" options={{ ...page, title: 'Projekte' }} />
          <Stack.Screen name="inbox" options={{ ...page, title: 'Mitteilungen' }} />
          <Stack.Screen name="account" options={{ ...page, title: 'Einstellungen', headerTransparent: false }} />
          <Stack.Screen name="search" options={{ ...page, title: 'Suche' }} />
          <Stack.Screen name="project/[id]" options={{ ...page, title: '' }} />
          <Stack.Screen
            name="project-form"
            options={{ presentation: 'formSheet', sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, title: 'Projekt' }}
          />
          <Stack.Screen
            name="preview"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.6, 1],
              sheetGrabberVisible: true,
              headerShown: false,
            }}
          />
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
